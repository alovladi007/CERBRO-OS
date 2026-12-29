"""Fit one of five disjoint development folds with the unmodified 40-epoch scheduler."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import resource
import sys
from time import monotonic, time_ns


HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PLAN = "c106407ed58eebcc00c74fbeb8e183c330597aff"
PLAN_DIGEST = "b9e793d4a21fca5c15524a2ca90edb317faa6d8049fe9209655ed5e8468d1dac"
REHEARSAL = "96e4d01ec27a9184655d2a8a41708394d330f76436ad1287a550b03ff4595adb"
sys.path.insert(0, str(HERE))


def check(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(path):
    check(path.is_file() and not path.is_symlink(), "Expected a regular file")
    return sha256(path.read_bytes()).hexdigest()


def expected(fold):
    check(type(fold) is int and 1 <= fold <= 5, "Use fold 1 through 5")
    return {f"{window}-{seed}" for window in ("pre", "post")
            for seed in range(6090 + 10*fold, 6100 + 10*fold)}


def binding():
    check(digest(ROOT / "docs" / "EEG-DEVELOPMENT-REBUILD-PLAN.md") == PLAN_DIGEST and
          digest(HERE / "eeg_restart_rehearsal.py") == REHEARSAL, "Frozen rebuild inputs changed")
    import eeg_restart_rehearsal as rehearsal
    pinned = rehearsal.plan()
    return dict(schema="cerebro-development-block-v1", plan=PLAN, planSha256=PLAN_DIGEST,
                blockSha256=digest(Path(__file__)), developmentSha256=pinned["trainingSha256"],
                sourcesSha256=pinned["implementationSha256"], versions=pinned["versions"],
                python=pinned["python"], threadCount=1)


def layout(root, fold):
    names = expected(fold)
    allowed = {name + ext for name in names for ext in (".npz", ".epoch.npz")}
    for item in root.iterdir():
        check(item.name in allowed and item.is_file() and not item.is_symlink() and
              item.stat().st_uid == os.getuid() and not item.stat().st_mode & 0o077,
              "Review unexpected checkpoint, interrupted write or permission")


def positions(report, fold):
    completed = report["completed"]
    for i, pairs in enumerate(completed["pairedByFold"], 1):
        check(i == fold or pairs == 0, "Cross-fold contamination")
    count = sum(completed["verified"].values())
    partial = report["partialFits"]
    saved = report["savedEpochs"]
    pairs = completed["pairedByFold"][fold-1]
    check(0 <= count <= 20 and 0 <= pairs <= 10 and count // 2 == pairs and
          0 <= partial <= 1 and saved <= 40*partial and count+partial <= 20 and
          report["remainingEpochs"] == 4000-40*count-saved, "Invalid fold counters")
    return dict(fits=count, pairs=pairs, completedEpochs=count*40+saved,
                checkpointEpochs=saved, missingFits=20-count-partial)


def block(training, root, fold, seconds, initialize=False):
    start = monotonic()
    expected(fold)
    check(type(seconds) is int and 0 <= seconds <= 36000, "Use 0 to 36000 seconds")
    meta = binding()
    import eeg_restart_rehearsal as rehearsal
    import eeg_continue as blocks
    import eeg_fold_audit as folds
    import eeg_training_cache as cache
    import eeg_recovery as recovery
    for path in (training.parent, training, root):
        rehearsal.private(path)
    check(training.is_file() and root.is_dir(), "Use a private development file and output directory")
    parent = root / f"fold-{fold}"
    checkpoint = parent / "checkpoints"
    identity = parent / "binding.json"
    signature = dict(meta, fold=fold)
    if initialize:
        parent.mkdir(mode=0o700)
        checkpoint.mkdir(mode=0o700)
        rehearsal.write_new(identity, signature)
    for path in (parent, checkpoint, identity):
        rehearsal.private(path)
    check(rehearsal.read_report(identity) == signature, "Different rebuild, fold or version")
    record = parent / f"block-{time_ns()}.json"
    with blocks.lease(parent):
        layout(checkpoint, fold)
        with blocks.lease(checkpoint):
            folds.audit(training, checkpoint)
            raw = recovery.collect([checkpoint], training)
            before = positions(raw, fold)
            slots = expected(fold)
            spent = 0
            if seconds and before["fits"] < 20:
                import eeg_encoder as encoder
                import eeg_encoder_resume as resume
                import eeg_validation_replay as replay
                encoder.setup()
                arrays = cache.load(training, mapped=True)
                tasks = [t for t in blocks.pending(checkpoint, arrays, raw["completed"], [fold])
                         if f"{t[3]}-{t[2]}" in slots]
                check(len(tasks) == 20-before["fits"], "Incomplete scheduling inventory")
                # A 40th-epoch snapshot may still require finalization after an interruption.
                spent = blocks.train_block(checkpoint, arrays, tasks, 800, encoder, resume, replay,
                                           deadline=start+seconds)
            layout(checkpoint, fold)
            after = positions(recovery.collect([checkpoint], training), fold)
        check(binding() == meta and after["completedEpochs"]-before["completedEpochs"] == spent,
              "Changed inputs or inconsistent progress")
        usage = resource.getrusage(resource.RUSAGE_SELF)
        result = dict(fold=fold, prior=before, current=after, newEpochs=spent, complete=after["pairs"] == 10,
                      elapsedMillis=round(1000*(monotonic()-start)), peakKiB=usage.ru_maxrss,
                      processCpuMillis=round(1000*(usage.ru_utime+usage.ru_stime)))
        if seconds:
            rehearsal.write_new(record, result)
        return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training", type=Path)
    parser.add_argument("private_output", type=Path)
    parser.add_argument("fold", type=int)
    parser.add_argument("--initialize", action="store_true", help="Create a new fold in the private directory")
    parser.add_argument("--seconds", type=int, default=0, help="Stop after a completed epoch. Zero checks only.")
    args = parser.parse_args()
    check(sys.flags.isolated and sys.dont_write_bytecode, "Invoke with -I -B")
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"

    def deny_network(event, _args):
        if event in {"socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind"}:
            raise PermissionError("Offline development replay")

    sys.addaudithook(deny_network)
    result = block(args.training, args.private_output, args.fold, args.seconds, args.initialize)
    print(json.dumps(result, allow_nan=False, sort_keys=True), flush=True)
    return 0 if result["complete"] or not args.seconds else 1


if __name__ == "__main__":
    raise SystemExit(main())
