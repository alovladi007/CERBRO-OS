"""Ephemeral recovery drill for private EEG development folds, including partial epochs."""
from contextlib import ExitStack, contextmanager
from hashlib import sha256
from importlib.metadata import version
import json
import os
from pathlib import Path
import resource
import shutil
import sys
from tempfile import TemporaryDirectory
from time import monotonic_ns

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import eeg_development_progress as progress
import eeg_run_restore as files

INSPECTOR = "ec5ac5506f6062bc3613c8c576be5e5c6ce25a240f8fbc6ae6b7de7a75376ecd"
ORIGINAL = "7a6d0dca9518c9fa3fe83bdfd30bc76f6620d59ae2addbef5f0048f098fedae6"
CAP = 24 * 1024**2
DIRECTORIES = tuple(d for i in range(1, 6) for d in (f"fold-{i}", f"fold-{i}/checkpoints"))
require = files.require


def software():
    lock, inspector = progress.binding()
    require(inspector == INSPECTOR and progress.block.digest(HERE/"eeg_run_restore.py") == ORIGINAL
            and version("cryptography") == "46.0.3")
    return lock, progress.block.digest(Path(__file__))


@contextmanager
def paused(root):
    # Same nonblocking locks as the frozen training operator. Do not wait or interrupt writers.
    with ExitStack() as stack:
        for folder in (root, *(root/d for d in DIRECTORIES)):
            stack.enter_context(files.lease(folder))
        yield


def index(root, lock):
    # The pinned reader validates names, source bindings, receipts and seed assignments.
    ledger = progress.manifest(root, lock)
    entries = {}
    total = 0
    for folder in DIRECTORIES:
        for path in sorted((root/folder).iterdir()):
            if path.name == "checkpoints" and "/" not in folder:
                files.owner(path, True)
                continue
            name = path.relative_to(root).as_posix()
            info = files.owner(path)
            require(name not in entries and 0 < info.st_size < (1_000_000 if "/" in folder else 32768))
            total += info.st_size
            require(total <= CAP)
            with files.reader(path, info.st_size+1) as stream:
                digest = files.transfer(stream, None, info.st_size)
            require(files.stamp(files.owner(path)) == files.stamp(info))
            entries[name] = (digest, files.stamp(info))
    require(5 <= len(entries) <= 5210)
    return entries, ledger


def compare(first, other):
    require(first.keys() == other.keys())
    for name, (digest, stamp) in first.items():
        found, restored = other[name]
        require(digest == found and stamp[2] == restored[2] and stamp[:2] != restored[:2])


def associated(entries):
    return progress.compact(["cerebro-rebuild-drill-v1", [[k, d, stamp[2]] for k, (d, stamp) in entries.items()]])


def write_once(path, payload):
    with files.new_file(path) as out:
        require(out.write(payload) == len(payload))
        out.flush()
        os.fsync(out.fileno())


def seal(root, entries, path):
    plaintext = bytearray()
    for name, (digest, stamp) in entries.items():
        with files.reader(root/name, stamp[2]+1) as stream:
            require(files.stamp(os.fstat(stream.fileno())) == stamp)
            data = stream.read()
            require(len(data) == stamp[2] and sha256(data).hexdigest() == digest)
            plaintext.extend(data)
            require(len(plaintext) <= CAP)
    key = AESGCM.generate_key(bit_length=256)
    nonce = os.urandom(12)
    write_once(path, AESGCM(key).encrypt(nonce, bytes(plaintext), associated(entries)))
    return key, nonce


def recover(path, key, nonce, entries, target):
    # Only the trusted in-memory source index supplies names and sizes. No archive paths are interpreted.
    size = sum(stamp[2] for _, stamp in entries.values())
    require(0 < size <= CAP)
    with files.reader(path, CAP+17) as stream:
        encrypted = stream.read()
    require(len(encrypted) == size+16)
    plaintext = AESGCM(key).decrypt(nonce, encrypted, associated(entries))
    require(len(plaintext) == size)
    target.mkdir(mode=0o700)
    for folder in DIRECTORIES:
        (target/folder).mkdir(mode=0o700)
    offset = 0
    for name, (digest, stamp) in entries.items():
        dest = target/name
        require(dest.parent.relative_to(target).as_posix() in DIRECTORIES and dest.resolve() == dest)
        data = plaintext[offset:offset+stamp[2]]
        require(len(data) == stamp[2] and sha256(data).hexdigest() == digest)
        write_once(dest, data)
        offset += len(data)
    require(offset == size)


def summarize(before, source, times, script):
    total = before["totals"]
    epochs = total["finalizedEpochs"]+total["checkpointEpochs"]
    require(total["fits"]+total["partialFits"]+total["missingFits"] == 100 and
            total["epochsWithTiming"]+total["epochsWithoutTiming"] == epochs)
    models = sum(key.endswith(".npz") for key in source)
    partial = sum(key.endswith(".epoch.npz") for key in source)
    require(models == total["fits"]+total["partialFits"] and partial == total["partialFits"])
    return dict(schema="cerebro-eeg-rebuild-restore-v2", operatorSha256=script, inspectorSha256=INSPECTOR,
                progressFileSha256=sha256(progress.encode(before)).hexdigest(),
                plan=before["binding"]["plan"], protocol=before["protocol"], scope="five development folds",
                completedFits=total["fits"], completePairs=total["pairs"], partialFits=partial,
                absentFits=total["missingFits"], completedEpochs=epochs, epochsWithoutTiming=total["epochsWithoutTiming"],
                filesCompared=len(source), receiptsCompared=len(source)-models-5, bindingsCompared=5,
                encryptedReadback=True, recomputedInventoryMatches=True, sourceStable=True, copyStable=True,
                observerIndependent=None, crossHost=False, durableBackup=False, trainingCacheIncluded=False,
                verifiedLosses=False, scoredPeople=0, trainingEpochsAdded=0, scratchRemoved=True,
                peakKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss, elapsedMicros=times)


def drill(training, root, scratch):
    started = monotonic_ns()
    lock, script = software()
    files.owner(training.parent, True)
    files.owner(scratch, True)
    progress.join.distinct([training, root, scratch])
    require(shutil.disk_usage(scratch).free > 4*CAP)
    require(not any(os.path.lexists(folder/".git") for folder in [scratch, *scratch.parents]))
    stamp = files.stamp(files.owner(training))
    files.verify_training(training)
    with paused(root):
        source, ledger = index(root, lock)
        rows = progress.inventory(training, root, ledger)
        before = progress.report(rows, lock, INSPECTOR)
        require(before["totals"]["fits"]+before["totals"]["partialFits"] > 0)
        checked = monotonic_ns()
        with TemporaryDirectory(dir=scratch, prefix="rebuild-") as temp:
            folder = Path(temp)
            target, backup = folder/"recovered", folder/"snapshot.enc"
            key, nonce = seal(root, source, backup)
            written = monotonic_ns()
            recover(backup, key, nonce, source, target)
            del key, nonce
            recovered, recovered_ledger = index(target, lock)
            compare(source, recovered)
            require(progress.compact(ledger) == progress.compact(recovered_ledger))
            readback = monotonic_ns()
            # Inspect recovered folds from scratch using the unchanged independent progress reader.
            after = progress.inspect(training, target)
            require(progress.encode(before) == progress.encode(after))
            require(index(target, lock) == (recovered, recovered_ledger))
            inspected = monotonic_ns()
        require(not folder.exists() and index(root, lock) == (source, ledger))
        require(software() == (lock, script) and files.stamp(files.owner(training)) == stamp)
    ended = monotonic_ns()
    def micros(a, b):
        # Quantize shared boundaries once, so the reported phases sum to the total.
        return (b-started)//1000 - (a-started)//1000
    return summarize(before, source, dict(source=micros(started, checked), seal=micros(checked, written),
                                          readback=micros(written, readback), recheck=micros(readback, inspected),
                                          finalChecks=micros(inspected, ended), total=micros(started, ended)), script)


def main():
    files.environment()
    os.environ.update(VECLIB_MAXIMUM_THREADS="1", BLIS_NUM_THREADS="1")
    sys.addaudithook(progress.offline)
    require(len(sys.argv) == 4)
    result = drill(*map(Path, sys.argv[1:]))
    data = json.dumps(result, allow_nan=False, sort_keys=True, indent=2).encode()+b"\n"
    require(len(data) < 4096)
    sys.stdout.buffer.write(data)


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("No receipt. Check source and archive pins, writer locks, private paths and inventory consistency.")
