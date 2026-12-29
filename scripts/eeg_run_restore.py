"""Ephemeral, offline recovery rehearsal for the published single-slot encoder run."""
import argparse
from contextlib import contextmanager
import fcntl
from hashlib import sha256
from importlib.metadata import version
from io import BytesIO
import json
import os
from pathlib import Path
import resource
import shutil
import signal
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from zipfile import ZIP_STORED, ZipFile, ZipInfo

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import eeg_restart_rehearsal as original

RUNNER = "96e4d01ec27a9184655d2a8a41708394d330f76436ad1287a550b03ff4595adb"
PUBLIC = "bb76dc8c556a8d3b2e0fb88f2fa5932fbfad535281cf161af8527ff804ee15c4"
FIRST = "491ee456c0356974bd4b3457fba39cc78dec1e2226eecd376f24ed39a8bece05"
LIMITS = {
    "dev.npz": 70_000_000,
    "run/plan.json": 32768,
    **{f"run/{name}.json": 32768 for name in original.STAGES},
    "run/paused.npz": 1_000_000,
    "run/observed.npz": 1_000_000,
    **{f"run/{arm}/{original.NAME}": 1_000_000 for arm in ("continuous", "restart")},
}
MAX_BACKUP = sum(LIMITS.values())+8192
BLOCK = 1024**2


def require(ok):
    if not ok:
        raise ValueError("Local recovery check failed")


def stamp(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_ctime_ns, info.st_mtime_ns


def owner(path, directory=False):
    require(path.is_absolute() and path.resolve(strict=True) == path and
            not path.is_relative_to(ROOT) and not ROOT.is_relative_to(path))
    info = path.lstat()
    require(info.st_uid == os.getuid() and not info.st_mode & 0o077)
    require(stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
    return info


@contextmanager
def reader(path, limit):
    before = owner(path)
    require(0 < before.st_size < limit)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        require(stamp(os.fstat(fd)) == stamp(before))
        yield stream
        require(stream.tell() == before.st_size and stamp(os.fstat(fd)) == stamp(before)
                and stamp(owner(path)) == stamp(before))


def new_file(path):
    return os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY | os.O_NOFOLLOW, 0o600), "wb")


@contextmanager
def lease(run):
    owner(run, True)
    fd = os.open(run, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def layout(training, run):
    owner(training.parent, True)
    require(not training.is_relative_to(run))
    files = {name: training if name == "dev.npz" else run/name[4:] for name in LIMITS}
    for folder in (run, run/"continuous", run/"restart"):
        owner(folder, True)
        expected = {p.name for p in files.values() if p.parent == folder}
        if folder == run:
            expected.update(("continuous", "restart"))
        with os.scandir(folder) as entries:
            for entry in entries:
                require(entry.name in expected)
                expected.remove(entry.name)
        require(not expected)
    return files


def transfer(source, dest, length):
    digest = sha256()
    done = 0
    while chunk := source.read(BLOCK):
        done += len(chunk)
        require(done <= length)
        digest.update(chunk)
        if dest is not None:
            require(dest.write(chunk) == len(chunk))
    require(done == length)
    return digest.hexdigest()


def snapshot(training, run, archive=None):
    """Read by a fixed allowlist. Record both byte digests and filesystem identities."""
    index = {}
    for name, path in layout(training, run).items():
        with reader(path, LIMITS[name]) as stream:
            info = os.fstat(stream.fileno())
            if archive is None:
                digest = transfer(stream, None, info.st_size)
            else:
                entry = ZipInfo(name)
                entry.external_attr = 0o100600 << 16
                with archive.open(entry, "w") as member:
                    digest = transfer(stream, member, info.st_size)
            index[name] = (digest, stamp(info))
    return index


def seal(training, run, backup):
    """One AES-GCM call. The ephemeral key and nonce stay in the supervising process."""
    owner(backup.parent, True)
    with BytesIO() as plain:
        with ZipFile(plain, "w", compression=ZIP_STORED, allowZip64=False) as archive:
            index = snapshot(training, run, archive)
        require(plain.tell() < MAX_BACKUP-16)
        key, nonce = AESGCM.generate_key(bit_length=256), os.urandom(12)
        ciphertext = AESGCM(key).encrypt(nonce, plain.getvalue(), None)
    with new_file(backup) as stream:
        require(stream.write(ciphertext) == len(ciphertext))
        stream.flush()
        os.fsync(stream.fileno())
    return key, nonce, index


def restore(backup, destination, key, nonce, index):
    """Authenticate before creating any restore file. Archive names never become output paths."""
    owner(destination.parent, True)
    require(set(index) == set(LIMITS))
    with reader(backup, MAX_BACKUP) as stream:
        content = AESGCM(key).decrypt(nonce, stream.read(MAX_BACKUP), None)
    with ZipFile(BytesIO(content)) as archive:
        require(archive.namelist() == list(LIMITS))
        for name, limit in LIMITS.items():
            info = archive.getinfo(name)
            require(info.compress_type == ZIP_STORED and info.external_attr == 0o100600 << 16 and
                    info.file_size == info.compress_size == index[name][1][2] and 0 < info.file_size < limit)
        destination.mkdir(mode=0o700)
        for directory in ("run", "run/continuous", "run/restart"):
            (destination/directory).mkdir(mode=0o700)
        for name in LIMITS:
            with archive.open(name) as stream, new_file(destination/name) as file:
                require(transfer(stream, file, index[name][1][2]) == index[name][0])
                file.flush()
                os.fsync(file.fileno())


def compare(source, restored):
    require(set(source) == set(restored) == set(LIMITS))
    for name in LIMITS:
        a, b = source[name], restored[name]
        require(a[0] == b[0] and a[1][2] == b[1][2] and a[1][:2] != b[1][:2])


def public_record(body, rechecked):
    """Require the exact published original stdout. Only the new verification clock may change."""
    data = body.copy()
    timing = None
    if rechecked:
        timing = original.timing({"timing": data.pop("recheckTiming")}, "verify")
        require(timing["peakKiB"] < original.RSS_LIMIT and timing["wallMillis"] > 0)
    raw = (json.dumps(data, allow_nan=False, sort_keys=True, indent=2)+"\n").encode()
    require(sha256(raw).hexdigest() == FIRST)
    return timing


def source_record(run):
    require(version("cryptography") == "46.0.3")
    runner = Path(original.__file__)
    require(runner == HERE/"eeg_restart_rehearsal.py" and not runner.is_symlink() and
            sha256(runner.read_bytes()).hexdigest() == RUNNER)
    published = (ROOT/"docs/EEG-RESTART-REHEARSAL.json").read_bytes()
    require(sha256(published).hexdigest() == PUBLIC)
    public_record(json.loads(published), True)

    def private_json(name):
        with reader(run/(name+".json"), 32768) as stream:
            return json.loads(stream.read(32768))
    require(private_json("plan") == original.plan())
    rows = {stage: private_json(stage) for stage in original.STAGES}
    public_record(original.aggregate(rows), False)


def verify_copy(destination):
    """Run only the existing verification command, with the copy as its sole data source."""
    env = dict(PATH="/usr/bin:/bin", LANG="C.UTF-8", HOME=str(destination), TMPDIR=str(destination),
               XDG_CACHE_HOME=str(destination), OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1",
               MKL_NUM_THREADS="1", NUMEXPR_NUM_THREADS="1", MALLOC_ARENA_MAX="1")
    command = [sys.executable, "-I", "-B", str(HERE/"eeg_restart_rehearsal.py"),
               str(destination/"dev.npz"), str(destination/"run"), "--verify-only"]
    with subprocess.Popen(command, env=env, cwd=destination, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, start_new_session=True) as proc:
        try:
            output, _ = proc.communicate(timeout=3700)
        except BaseException:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait()
            raise
        require(proc.returncode == 0 and 0 < len(output) <= 8192)
    return public_record(json.loads(output), True)


def environment():
    require(sys.platform.startswith("linux") and sys.flags.isolated and sys.dont_write_bytecode and
            len(os.sched_getaffinity(0)) == 1)
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[key] = "1"


def verify_training(training):
    import eeg_training_cache as cache
    info = owner(training)
    require(info.st_size < LIMITS["dev.npz"] and cache.PIN == original.PIN)
    cache.load(training, mapped=True)
    require(stamp(owner(training)) == stamp(info))


def drill(training, run, scratch):
    environment()
    owner(scratch, True)
    require(not scratch.is_relative_to(run) and shutil.disk_usage(scratch).free > 2*MAX_BACKUP+100*BLOCK)
    started = time.monotonic_ns()
    with lease(run):
        layout(training, run)
        source_record(run)
        verify_training(training)
        with TemporaryDirectory(dir=scratch, prefix="eeg-restore-") as temp:
            directory = Path(temp)
            backup, copy = directory/"backup.enc", directory/"recovered"
            key, nonce, source = seal(training, run, backup)
            encrypted = time.monotonic_ns()
            restore(backup, copy, key, nonce, source)
            del key, nonce
            restored = snapshot(copy/"dev.npz", copy/"run")
            compare(source, restored)
            source_record(copy/"run")
            ready = time.monotonic_ns()
            timing = verify_copy(copy)
            verified = time.monotonic_ns()
            require(snapshot(copy/"dev.npz", copy/"run") == restored)
            require(snapshot(training, run) == source)
            source_record(run)
        require(not directory.exists())
    done = time.monotonic_ns()

    def ms(a, b):
        return round((b-a)/1_000_000, 3)
    return dict(schema="cerebro-eeg-local-restore-v1", designSlots=1, filesCompared=len(source),
                encryptedReadback=True, distinctRestoredFiles=True, restoredFilesStable=True,
                originalFilesStable=True, publishedSummaryReproduced=True, temporaryDirectoryRemoved=True,
                wallMillis=dict(checkAndSeal=ms(started, encrypted), restoreAndCompare=ms(encrypted, ready),
                                replay=ms(ready, verified), finalChecksAndCleanup=ms(verified, done),
                                total=ms(started, done)),
                supervisorPeakKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                verificationProcess={k: timing[k] for k in ("wallMillis", "cpuMillis", "peakKiB")},
                additionalTrainingEpochs=0, crossHost=False, independentOperator=None, backupDurability=None)


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise ValueError("Unexpected arguments")


def main():
    cli = Parser(description=__doc__, allow_abbrev=False)
    for name in ("training", "run", "scratch"):
        cli.add_argument(name, type=Path)
    try:
        options = cli.parse_args()
        print(json.dumps(drill(options.training, options.run, options.scratch),
                         sort_keys=True, allow_nan=False, indent=2))
        return 0
    except (Exception, KeyboardInterrupt):
        print(json.dumps({"ok": False, "status": "local-restore-not-verified"}))
        return 1


if __name__ == "__main__":
    sys.exit(main())
