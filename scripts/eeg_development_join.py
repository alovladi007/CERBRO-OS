"""Join and independently recheck the five development blocks. No evaluation data interface."""
import argparse
from contextlib import ExitStack
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import resource
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
DRIVER = "89444a82e30491156a64c83c8813d55b1422b18946e60e3e98b4e2ec0498bb94"
PRIOR = "bb76dc8c556a8d3b2e0fb88f2fa5932fbfad535281cf161af8527ff804ee15c4"
FOLDS = range(1, 6)
FINAL = dict(fits=20, pairs=10, completedEpochs=800, checkpointEpochs=0, missingFits=0)


def require(ok, message):
    if not ok:
        raise ValueError(message)


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def position(d):
    require(type(d) is dict and d.keys() == FINAL.keys() and all(integer(v, 0, 800) for v in d.values()),
            "Invalid position")
    fits, saved = d["fits"], d["checkpointEpochs"]
    require(fits <= 20 and saved <= 40 and d["completedEpochs"] == fits*40+saved and
            d["pairs"] == fits//2 and d["missingFits"] == 20-fits-int(saved > 0),
            "Invalid training counters")
    return d["completedEpochs"]


def timings(rows, fold):
    # A kill can leave a verified partial without a timing receipt. Preserve that
    # gap and never claim that the available CPU figure covers those epochs.
    require(1 <= len(rows) <= 1000, "Missing or excessive block receipts")
    last = dict(fits=0, pairs=0, completedEpochs=0, checkpointEpochs=0, missingFits=20)
    unmeasured = cpu = wall = peak = 0
    for item in rows:
        require(type(item) is dict and set(item) == {"prior", "current", "fold", "newEpochs", "complete",
                "elapsedMillis", "peakKiB", "processCpuMillis"} and integer(item["fold"], fold, fold),
                "Invalid block receipt")
        prior, current = item["prior"], item["current"]
        start, end, old = position(prior), position(current), position(last)
        require(start >= old and (start > old or prior == last) and start <= end and
                current["fits"] >= prior["fits"] and prior["fits"] >= last["fits"] and
                integer(item["newEpochs"], end-start, end-start) and
                item["complete"] is (current == FINAL), "Block order or accounting discrepancy")
        require(all(integer(item[k], 1, 10**10) for k in ("processCpuMillis", "elapsedMillis", "peakKiB")),
                "Invalid block timing")
        unmeasured += start-old
        cpu += item["processCpuMillis"]
        wall += item["elapsedMillis"]
        peak = max(peak, item["peakKiB"])
        last = current
    require(last == FINAL, "No finalization receipt")
    return dict(blocks=len(rows), epochsWithTiming=800-unmeasured, epochsWithoutTiming=unmeasured,
                recordedCpuMillis=cpu, summedBlockMillis=wall, largestRecordedProcessKiB=peak)


def validate_replay(report, audit, schema, tolerance, pin):
    require(all(k in report and report[k] == v for k, v in audit.items() if k != "schema")
            and report["schema"] == schema and report["trainingSha256"] == pin
            and report["tolerance"] == tolerance
            and type(report["maxAbsoluteError"]) in (float, int) and 0 <= report["maxAbsoluteError"] <= tolerance,
            "Validation reader failed")
    return dict(maxAbsoluteError=report["maxAbsoluteError"], tolerance=tolerance)


def complete(report):
    audit = report["completed"]
    require(report["schema"] == "cerbro-recovery-v1" and audit["schema"] == "cerbro-fit-audit-v1"
            and audit["complete"] is True and audit["expected"] == 100
            and audit["verified"] == {"pre":50, "post":50} and audit["pairedByFold"] == [10]*5 and
            all(integer(report[k], 0, 0) for k in ("partialFits", "savedEpochs", "remainingEpochs", "absentFits")),
            "Complete matched inventory required")
    return audit


def fingerprint(directories):
    names = {}
    for directory in directories:
        for path in directory.iterdir():
            stat = path.stat()
            require(not path.is_symlink() and path.is_file() and stat.st_uid == os.getuid() and
                    stat.st_mode & 0o077 == 0 and stat.st_nlink == 1 and 0 < stat.st_size <= 1 << 20 and
                    path.name not in names and re.fullmatch(r"(?:pre|post)-61[0-4][0-9]\.npz", path.name),
                    "Unexpected or shared checkpoint")
            names[path.name] = sha256(path.read_bytes()).hexdigest()
    require(len(names) == 100, "Incomplete fit inventory")
    return sha256(json.dumps(names, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def distinct(paths):
    for i, a in enumerate(paths):
        for b in paths[:i]:
            require(not a.is_relative_to(b) and not b.is_relative_to(a), "Separate workspaces required")


def manifest(folder, fold, binding, reader):
    found = sorted(path.name for path in folder.iterdir())
    receipts = [name for name in found if re.fullmatch(r"block-[0-9]{19}\.json", name)]
    require(sorted(receipts+["binding.json", "checkpoints"]) == found and
            reader(folder/"binding.json") == dict(binding, fold=fold), "Unrecognized fold or rebuild")
    return timings([reader(folder/name) for name in receipts], fold)


def join(training, root, reference, output, verify=False):
    import eeg_development_block as driver
    require(driver.digest(HERE/"eeg_development_block.py") == DRIVER and
            driver.digest(HERE.parent/"docs/EEG-RESTART-REHEARSAL.json") == PRIOR, "Rebuild sources changed")
    binding = driver.binding()
    import eeg_restart_rehearsal as prior
    import eeg_continue as blocks
    import eeg_fold_audit as folds
    import eeg_recovery as recovery
    import eeg_training_cache as cache
    require(training.is_file() and root.is_dir() and reference.is_dir(), "Invalid rebuild workspace")
    for path in (training, training.parent, root, reference, output.parent):
        prior.private(path)
    require(output.is_absolute() and output.name not in ("", ".", "..") and
            not output.is_symlink() and output.exists() == verify, "Choose a new recovery target or verify a copy")
    distinct([training, root, reference, output])
    require({path.name for path in root.iterdir()} == {f"fold-{i}" for i in FOLDS}, "Five folds required")
    with ExitStack() as locks:
        locks.enter_context(blocks.lease(reference))
        paths, performance = [], []
        for fold in FOLDS:
            folder = root / f"fold-{fold}"
            ckpt = folder/"checkpoints"
            for path in (folder, ckpt):
                prior.private(path)
                locks.enter_context(blocks.lease(path))
            driver.layout(ckpt, fold)
            performance.append(manifest(folder, fold, binding, prior.read_report))
            summary = recovery.collect([ckpt], training)
            require(driver.positions(summary, fold) == FINAL and
                    summary["completed"]["verified"] == {"pre":10, "post":10}, "Unfinished fold")
            rows = folds.audit(training, ckpt)["rows"]
            require(all(row["pairs"] == (10 if i == fold else 0) for i, row in enumerate(rows, 1)),
                    "Fold assignment mismatch")
            paths.append(ckpt)
        before = fingerprint(paths)
        initial = recovery.collect(paths, training)
        audit = complete(initial)
        if not verify:
            require(recovery.collect(paths, training, output=output) == initial, "Changing input")
        prior.private(output)
        locks.enter_context(blocks.lease(output))
        require(fingerprint([output]) == before and recovery.collect([output], training) == initial,
                "Restored bytes or audit differ")
        require(folds.audit(training, output)["complete"], "Restored folds failed")
        prior.split_check(cache.load(training, mapped=True))
        import eeg_encoder as encoder
        import eeg_validation_replay as original
        import eeg_numpy_replay as independent
        encoder.setup()
        # Verify the archived reproduction separately. Nothing from it is copied into the rebuild.
        require(prior.read_report(reference/"plan.json") == prior.plan(), "Rehearsal plan mismatch")
        rehearsal = prior.verify(training, reference)
        require(rehearsal == prior.read_report(reference/"verify.json")["result"] and
                prior.compare_fits(output, reference/"continuous") == rehearsal["matched"] and
                rehearsal["matched"]["tensorsCompared"] == 21, "Earlier rehearsal differs")
        a = validate_replay(original.replay(output, training, mapped=True)[1], audit,
                            "cerbro-validation-replay-v1", 1e-12, prior.PIN)
        b = validate_replay(independent.evaluate(output, training, mapped=True), audit,
                            "cerbro-numpy-replay-v1", 1e-6, prior.PIN)
        require(driver.binding() == binding and fingerprint(paths) == before == fingerprint([output]) and
                recovery.collect([output], training) == initial, "Inputs changed during verification")
        for fold, timing in enumerate(performance, 1):
            require(manifest(root/f"fold-{fold}", fold, binding, prior.read_report) == timing,
                    "Block receipts changed")
        return dict(schema="cerebro-development-join-v1", binding=binding, joinSha256=driver.digest(Path(__file__)),
                    developmentTrials=2692, developmentPeople=60, protocol=audit["protocol"], pairs=50,
                    pairsByFold=audit["pairedByFold"], verified=audit["verified"], epochs=4000,
                    archiveSetSha256=before, torchReplay=a, numpyReplay=b, timingsByFold=performance,
                    pre6100=dict(epochIdentical=True, lossBitsIdentical=True, stateDigestIdentical=True,
                                 identicalTensors=21), evaluatedTestPeople=0)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("training", "root", "reference", "output"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("--verify", action="store_true", help="Only replay an existing exact joined copy")
    args = parser.parse_args()
    require(sys.platform.startswith("linux") and sys.flags.isolated and sys.dont_write_bytecode,
            "Use python -I -B on Linux")
    require(len(os.sched_getaffinity(0)) == 1, "Use one logical CPU")
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"

    def offline(event, _args):
        if event in {"socket.connect", "socket.sendto", "socket.getaddrinfo", "socket.bind"}:
            raise PermissionError("Offline development verification")

    sys.addaudithook(offline)
    print(json.dumps(join(**vars(args)), allow_nan=False, sort_keys=True, indent=2))


if __name__ == "__main__":
    main()
