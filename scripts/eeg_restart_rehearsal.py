"""Offline, single-slot interruption rehearsal. Never score a test cohort."""
import argparse
from datetime import datetime, timezone
import fcntl
from hashlib import sha256
from importlib.metadata import version
import json
from math import isfinite
import os
from pathlib import Path
import resource
import subprocess
import sys
from tempfile import TemporaryDirectory
import time


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SEED, WINDOW, EPOCHS, PAUSE = 6100, "pre", 40, 20
NAME = f"{WINDOW}-{SEED}.npz"
PARTIAL = f"{WINDOW}-{SEED}.epoch.npz"
PIN = "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf"
IMPLEMENTATION = "93448e66dbc3bb4e79bb4be1d2baa5839daa8cb79f01504d48ff1f543995eba1"
SOURCES = ("eeg_encoder eeg_encoder_resume eeg_continue eeg_fold_audit eeg_fit_audit eeg_training_cache "
           "eeg_recovery eeg_validation_replay eeg_numpy_replay eeg_transfer physionet_baseline "
           "physionet_fetch physionet_imagery packed_imagery graz_fetch").split()
RSS_LIMIT = 900 * 1024
STAGES = ("continuous", "interrupt", "resume", "verify")


class RehearsalError(ValueError):
    pass


def check(ok, reason):
    if not ok:
        raise RehearsalError(reason)


def plan():
    h = sha256()
    for module in sorted(SOURCES):
        source = HERE / (module + ".py")
        check(not source.is_symlink(), "Unexpected source link")
        h.update(module.encode() + b"\0" + sha256(source.read_bytes()).digest())
    check(h.hexdigest() == IMPLEMENTATION, "Reviewed encoder source changed")
    versions = {key: version(key) for key in ("numpy", "scipy", "torch", "mne")}
    check(versions == dict(numpy="2.3.5", scipy="1.17.0", torch="2.8.0+cpu", mne="1.10.2")
          and sys.version_info[:2] == (3, 12), "Use the pinned CPU encoder environment")
    return dict(schema="cerebro-single-fit-rehearsal-v1", trainingSha256=PIN,
                implementationSha256=IMPLEMENTATION, runnerSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                seed=SEED, window=WINDOW, innerFold=1, epochs=EPOCHS, pauseAfter=PAUSE,
                python=sys.version.split()[0], versions=versions, computeThreads=1)


def private(path):
    check(path.is_absolute() and path.resolve(strict=True) == path and not path.is_relative_to(ROOT) and
          path.stat().st_uid == os.getuid() and not path.stat().st_mode & 0o077, "Private canonical path required")


def write_new(path, data):
    with path.open("xb") as f:
        f.write(json.dumps(data, sort_keys=True, allow_nan=False, indent=2).encode() + b"\n")
        f.flush()
        os.fsync(f.fileno())


def read_report(path):
    private(path)
    check(path.is_file() and path.stat().st_size < 32768, "Unexpected report")
    return json.loads(path.read_bytes())


def split_check(arrays):
    import eeg_fold_audit as folds
    row = folds.distribution(arrays["ids"], arrays["y"])[0]
    check(row == dict(fold=1, trainingTrials=2154, validationLeft=267, validationRight=271, batchesPerEpoch=34),
          "Frozen development split changed")


def write_baseline(folder, arrays, enc):
    x, y, ids = map(enc.torch.from_numpy, (arrays[WINDOW], arrays["y"], arrays["ids"]))
    state, chosen, loss = enc.fit(x, y, ids, SEED, epochs=EPOCHS)
    metadata = dict(seed=SEED, window=WINDOW, identity=enc.identity(), epoch=chosen, validation=loss,
                    digest=enc.digest_state(state))
    enc.write(folder / NAME, state, metadata)


def compare_fits(left, right):
    """Check the full persisted tensor state and binary64 loss, not just prediction agreement."""
    import numpy as np
    import eeg_fit_audit as fits
    info = [fits.check(folder / NAME, WINDOW, SEED, fits.identity()) for folder in (left, right)]
    a, b = info
    check(a[1] == b[1], "Selected epoch mismatch")
    check(float(a[2]).hex() == float(b[2]).hex(), "Validation loss mismatch")
    check(a[0] == b[0], "State digest mismatch")
    with np.load(left / NAME, allow_pickle=False) as first, np.load(right / NAME, allow_pickle=False) as second:
        for key in fits.TENSORS:
            check(first[key].tobytes() == second[key].tobytes(), "Tensor byte mismatch")
    return dict(epoch=a[1], validation=a[2], lossHex=float(a[2]).hex(), weightsSha256=a[0].hex(),
                tensorsCompared=len(fits.TENSORS))


def validate(folder, training):
    import eeg_numpy_replay as independent
    import eeg_validation_replay as original
    torch_report = original.replay(folder, training, mapped=True, require_complete=False)[1]
    numpy_report = independent.evaluate(folder, training, mapped=True)
    for result, limit in [(torch_report, 1e-12), (numpy_report, 1e-6)]:
        check(result["verified"] == {"pre": 1, "post": 0} and result["tolerance"] == limit and
              0 <= result["maxAbsoluteError"] <= limit, "Unexpected validation replay")
    return dict(torchError=torch_report["maxAbsoluteError"], numpyError=numpy_report["maxAbsoluteError"])


def snapshot(path, training):
    import eeg_recovery as recovery
    import eeg_training_cache as cache
    private(path)
    tag = dict(recovery.tags(cache.load(training, mapped=True))[WINDOW], seed=SEED)
    raw = recovery.read(path)
    epoch, content_digest = recovery.partial(raw, tag)
    return dict(epoch=epoch, sha256=sha256(raw).hexdigest(), stateSha256=content_digest)


def verify(training, work):
    import eeg_training_cache as cache
    split_check(cache.load(training, mapped=True))
    left, right = work / "continuous", work / "restart"
    for directory in (left, right):
        private(directory)
    check(all({p.name for p in directory.iterdir()} == {NAME} for directory in (left, right)),
          "Unexpected fit inventory")
    for path in (left / NAME, right / NAME):
        private(path)
    matched = compare_fits(left, right)
    paused = snapshot(work / "paused.npz", training)
    observed = snapshot(work / "observed.npz", training)
    check(paused["epoch"] == PAUSE and PAUSE < observed["epoch"] <= EPOCHS, "Unexpected restart boundary")
    replays = [validate(directory, training) for directory in (left, right)]
    check(replays[0] == replays[1] and compare_fits(left, right) == matched, "Verification changed")
    return dict(matched=matched, paused=paused, observed=observed, validation=replays[0])


def execute_stage(stage, training, work):
    import eeg_continue as blocks
    import eeg_training_cache as cache
    import eeg_fit_audit as fits
    check(cache.PIN == PIN, "Development cache pin changed")
    if stage == "continuous":
        import eeg_encoder as enc
        enc.setup()
        check(enc.identity() == fits.identity(), "Unexpected CPU identity")
        arrays = cache.load(training, mapped=True)
        split_check(arrays)
        folder = work / "continuous"
        write_baseline(folder, arrays, enc)
        fits.check(folder / NAME, WINDOW, SEED, fits.identity())
        return {"epochs": EPOCHS}
    if stage == "verify":
        import eeg_encoder as enc
        enc.setup()
        return verify(training, work)
    check(stage in ("interrupt", "resume"), "Unknown stage")
    folder = work / "restart"
    pause = stage == "interrupt"
    check({p.name for p in folder.iterdir()} == (set() if pause else {PARTIAL}), "Unexpected active fit")
    if not pause:
        check(snapshot(folder / PARTIAL, training) == read_report(work / "interrupt.json")["result"]["paused"],
              "Paused bytes changed")
    # The original scheduler starts with pre-6100 and resumes its sole pending snapshot first.
    spent = PAUSE if pause else EPOCHS - PAUSE
    state = blocks.execute(training, folder, spent, priority=[1])
    check(state["remainingEpochs"] == 4000 - (PAUSE if pause else EPOCHS), "Unexpected epoch budget")
    if pause:
        check(state["partialFits"] == 1 and {p.name for p in folder.iterdir()} == {PARTIAL}, "Bad pause")
        paused = snapshot(folder / PARTIAL, training)
        check(paused["epoch"] == PAUSE, "Paused at wrong epoch")
        os.link(folder / PARTIAL, work / "paused.npz")
        return dict(epochs=spent, paused=paused)
    check(state["completed"]["verified"] == {"pre": 1, "post": 0} and state["partialFits"] == 0,
          "Unexpected fit after resume")
    return dict(epochs=spent)


def child(stage, training, work):
    def offline(event, args):
        if event in ("socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind"):
            raise PermissionError("Offline rehearsal")
    sys.addaudithook(offline)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    check(read_report(work / "plan.json") == plan(), "Rehearsal identity changed")
    result = execute_stage(stage, training, work)
    check(read_report(work / "plan.json") == plan(), "Source changed")
    usage = resource.getrusage(resource.RUSAGE_SELF)
    check(usage.ru_maxrss < RSS_LIMIT, "Exceeded worker memory budget")
    print(json.dumps(dict(result=result, peakKiB=usage.ru_maxrss,
                          cpuMillis=round(1000 * (usage.ru_utime + usage.ru_stime))), allow_nan=False))


def utc():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def millis(delta):
    return round(delta / 1_000_000, 3)


def observe(work):
    """Retain the first observed atomic replacement without opening the file being written."""
    active = work / "restart" / PARTIAL
    try:
        if active.samefile(work / "paused.npz"):
            return False
        os.link(active, work / "observed.npz")
        return True
    except FileNotFoundError:
        return False


def supervise(stage, training, work, stopped=None):
    code = ("import sys,pathlib;sys.path.insert(0,sys.argv[1]);from eeg_restart_rehearsal import child;"
            "child(sys.argv[2],pathlib.Path(sys.argv[3]),pathlib.Path(sys.argv[4]))")
    args = [sys.executable, "-I", "-B", "-c", code, str(HERE), stage, str(training), str(work)]
    with TemporaryDirectory(dir=work) as scratch:
        env = dict(PATH="/usr/bin:/bin", LANG="C.UTF-8", TMPDIR=scratch, HOME=scratch, XDG_CACHE_HOME=scratch,
                   OMP_NUM_THREADS="1", OPENBLAS_NUM_THREADS="1", MKL_NUM_THREADS="1",
                   NUMEXPR_NUM_THREADS="1", VECLIB_MAXIMUM_THREADS="1", MALLOC_ARENA_MAX="1")
        observed = None
        start = utc()
        before = time.monotonic_ns()
        with subprocess.Popen(args, cwd=scratch, env=env, stdin=subprocess.DEVNULL,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as worker:
            try:
                while worker.poll() is None:
                    if stage == "resume" and observed is None and observe(work):
                        observed = time.monotonic_ns()
                    try:
                        status = Path(f"/proc/{worker.pid}/status").read_text()
                    except (FileNotFoundError, ProcessLookupError):
                        continue
                    for line in status.splitlines():
                        if line.startswith("VmHWM:"):
                            check(int(line.split()[1]) < RSS_LIMIT, "Worker memory limit reached")
                    check(time.monotonic_ns() - before < 3600 * 10**9, "One-hour phase limit reached")
                    time.sleep(.05)
            except BaseException:
                worker.kill()
                worker.wait()
                raise
            end = time.monotonic_ns()
            finish = utc()
            check(worker.returncode == 0, f"Worker failed in {stage}")
            data = json.loads(worker.stdout.read(8192))
    elapsed = dict(stage=stage, startedAt=start, stoppedAt=finish, wallMillis=millis(end-before),
                   cpuMillis=data["cpuMillis"], peakKiB=data["peakKiB"])
    if stage == "resume":
        check(stopped is not None and observed is not None, "No resumed checkpoint observed")
        elapsed.update(stopToLaunchMillis=millis(before-stopped), stopToObservedCheckpointMillis=millis(observed-stopped))
    return dict(timing=elapsed, result=data["result"]), end


def timing(row, stage):
    data = row["timing"]
    numeric = {"cpuMillis", "wallMillis", "peakKiB"}
    if stage == "resume":
        numeric.update({"stopToLaunchMillis", "stopToObservedCheckpointMillis"})
    check(set(data) == numeric | {"stage", "startedAt", "stoppedAt"} and data["stage"] == stage and
          all(type(data[k]) in (int, float) and 0 <= data[k] and isfinite(data[k]) for k in numeric),
          "Invalid timing fields")
    for field in ("startedAt", "stoppedAt"):
        stamp = datetime.strptime(data[field], "%Y-%m-%dT%H:%M:%S.%fZ")
        check(stamp.isoformat(timespec="milliseconds") + "Z" == data[field], "Invalid phase timestamp")
    return data


def aggregate(rows, verification=None):
    result = rows["verify"]["result"]
    check(rows["interrupt"]["result"]["paused"] == result["paused"], "Pause snapshot changed")
    check([rows[k]["result"]["epochs"] for k in STAGES[:3]] == [EPOCHS, PAUSE, EPOCHS-PAUSE],
          "Unexpected training work")
    # No fit, validation score, per-fit digest, subject, path or person-level output.
    summary = dict(schema="cerebro-restart-result-v1", designSlots=1, completedPaths=2,
                   selectedEpochIdentical=True, validationBitsIdentical=True, stateDigestIdentical=True,
                   tensorsIdentical=result["matched"]["tensorsCompared"], pauseAfter=PAUSE,
                   firstObservedResumeEpoch=result["observed"]["epoch"], **result["validation"],
                   originalTimings=[timing(rows[k], k) for k in STAGES])
    if verification is not None:
        check(verification["result"] == result, "Retained evidence disagrees with fresh verification")
        summary["recheckTiming"] = timing(verification, "verify")
    return summary


def rehearse(training, work, verify_only=False):
    check(sys.platform.startswith("linux") and sys.flags.isolated and sys.dont_write_bytecode,
          "Use Linux and python -I -B")
    check(len(os.sched_getaffinity(0)) == 1, "Pin one logical CPU with taskset")
    os.umask(0o077)
    private(training)
    private(training.parent)
    check(training.is_file() and 0 < training.stat().st_size < 70_000_000, "Unexpected cache type or size")
    check(work.is_absolute() and work.parent.resolve(strict=True) == work.parent and
          not work.is_relative_to(ROOT) and work.name not in ("", ".", ".."), "Unsafe output path")
    identity = plan()
    if not verify_only:
        work.mkdir(mode=0o700, exist_ok=False)
    private(work)
    descriptor = os.open(work, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if verify_only:
            check(read_report(work / "plan.json") == identity, "Changed plan")
            rows = {stage: read_report(work / (stage+".json")) for stage in STAGES}
            replay, _ = supervise("verify", training, work)
            return aggregate(rows, replay)
        write_new(work / "plan.json", identity)
        for name in ("continuous", "restart"):
            (work / name).mkdir(mode=0o700)
        rows, stopped = {}, None
        for stage in STAGES:
            print(utc(), stage, "starting", file=sys.stderr, flush=True)
            row, stopped = supervise(stage, training, work, stopped)
            rows[stage] = row
            write_new(work / (stage + ".json"), row)
            print(utc(), stage, "finished", row["timing"]["wallMillis"], "ms", file=sys.stderr, flush=True)
        return aggregate(rows)
    finally:
        os.close(descriptor)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--verify-only", action="store_true")
    options = parser.parse_args()
    try:
        report = rehearse(options.training, options.output, options.verify_only)
    except RehearsalError as exc:
        sys.exit(str(exc))
    except (OSError, KeyError, ImportError, TypeError, ValueError, OverflowError):
        sys.exit("Rehearsal unavailable. Check private storage, runtime pins and existing outputs.")
    print(json.dumps(report, sort_keys=True, allow_nan=False, indent=2))
