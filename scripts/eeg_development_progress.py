"""Read-only inventory for a paused five-fold rebuild. No training or scoring.

From the pinned Linux environment, stop all writers first. Outside the work
directory, keep stdout as a private planning snapshot. Exit 2 means unfinished
work or incomplete receipts. Only the independent join can validate a rebuild.
"""
from contextlib import ExitStack
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import eeg_development_block as block
import eeg_development_join as join
import eeg_restart_rehearsal as rehearsal

SCHEMA = "cerebro-development-progress-v1"
JOIN = "c018e72e5eec96873dcc6511c7966aae5c151c9d5e3aa7e256501eceab36db6a"
DRIVER = "89444a82e30491156a64c83c8813d55b1422b18946e60e3e98b4e2ec0498bb94"
PROTOCOL = "58a79213e8192b7b19ccac95bfa0114fdd422f4c"
WINDOWS = ("pre", "post")
RECEIPT = {"prior", "current", "fold", "newEpochs", "complete", "elapsedMillis", "peakKiB", "processCpuMillis"}
ZERO = dict(fits=0, pairs=0, completedEpochs=0, checkpointEpochs=0, missingFits=20)


def ensure(ok, message):
    if not ok:
        raise ValueError(message)


def binding():
    ensure(block.digest(HERE/"eeg_development_block.py") == DRIVER == join.DRIVER and
           block.digest(HERE/"eeg_development_join.py") == JOIN, "Rebuild source drift")
    value = block.binding()  # Plan, rehearsal, 15 dependencies and numerical package pins.
    ensure(value["python"] == "3.12.16" and value["blockSha256"] == DRIVER, "Runtime drift")
    return value, block.digest(Path(__file__))


def transition(a, b):
    n = join.position(b) - join.position(a)
    ensure(n >= 0 and b["fits"] >= a["fits"], "Receipt history went backwards")
    # A 40th-epoch image can become a selected fit with zero new epochs.
    if n == 0 and a != b:
        ensure(a["checkpointEpochs"] == 40 and b["fits"] == a["fits"] + 1, "Impossible finalization")
    return n


def timing(rows, fold, audited):
    """Allow missing timing evidence. Reject contradictions with the observed inventory."""
    ensure(len(rows) <= 1000, "Too many receipts")
    last = ZERO
    measured = wall = cpu = peak = gaps = 0
    for r in rows:
        ensure(type(r) is dict and set(r) == RECEIPT and join.integer(r["fold"], fold, fold),
               "Wrong receipt fields or fold")
        a, b = r["prior"], r["current"]
        if transition(last, a) == 0 and last != a:
            gaps += 1
        n = transition(a, b)
        ensure(join.integer(r["newEpochs"], n, n) and r["complete"] is (b == join.FINAL) and
               all(join.integer(r[k], 1, 10**10) for k in ("processCpuMillis", "elapsedMillis", "peakKiB")),
               "Invalid timing receipt")
        measured += n
        cpu += r["processCpuMillis"]
        wall += r["elapsedMillis"]
        peak = max(peak, r["peakKiB"])
        last = b
    tail = transition(last, audited)
    gaps += int(tail == 0 and last != audited)
    missing = join.position(audited) - measured
    ensure(0 <= tail <= missing, "Invalid timing coverage")
    out = dict(blocks=len(rows), epochsWithTiming=measured, epochsWithoutTiming=missing,
               recordedCpuMillis=cpu or None, summedBlockMillis=wall or None,
               largestRecordedProcessKiB=peak or None)
    final = last == join.FINAL
    # The frozen join rejects equal-epoch transitions between receipts.
    # Preserve that discrepancy, even if all 800 epochs have timings.
    if final and not gaps:
        ensure(out == join.timings(rows, fold), "Join timing disagreement")
    return dict(**out, tailGapEpochs=tail, sameEpochGaps=gaps, finalReceipt=final)


def slots(fold):
    order = [f"{window}-{seed}" for seed in range(6090+10*fold, 6100+10*fold) for window in WINDOWS]
    ensure(set(order) == block.expected(fold), "Unknown slot")
    return order


def describe(fold, finished, partial, rows):
    order = slots(fold)
    n = len(finished)
    ensure(finished == set(order[:n]) and len(partial) <= 1, "Unexpected scheduler order")
    checkpoint = next(iter(partial), None)
    epoch = 0
    if partial:
        ensure(n < 20 and checkpoint == order[n] and join.integer(partial[checkpoint], 1, 40),
               "Unexpected partial or stale checkpoint")
        epoch = partial[checkpoint]
    missing = order[n + len(partial):]
    state = dict(fits=n, pairs=n//2, completedEpochs=n*40+epoch,
                 checkpointEpochs=epoch, missingFits=len(missing))
    return dict(fold=fold, **state, checkpoint=checkpoint, missing=missing, timing=timing(rows, fold, state))


def report(rows, lock, inspector):
    ensure([row["fold"] for row in rows] == list(join.FOLDS), "Incomplete rebuild inventory")
    fits = sum(r["fits"] for r in rows)
    pairs = sum(r["pairs"] for r in rows)
    epochs = sum(r["checkpointEpochs"] for r in rows)
    partial = sum(r["checkpoint"] is not None for r in rows)
    missing = sum(r["missingFits"] for r in rows)
    timed = sum(r["timing"]["epochsWithTiming"] for r in rows)
    untimed = sum(r["timing"]["epochsWithoutTiming"] for r in rows)
    receipts = sum(r["timing"]["finalReceipt"] for r in rows)
    gaps = sum(r["timing"]["sameEpochGaps"] for r in rows)
    ensure(fits + partial + missing == 100 and timed + untimed == 40*fits + epochs, "Inventory mismatch")
    totals = dict(pre=fits-pairs, post=pairs, fits=fits, pairs=pairs, remainingFits=100-fits,
                  remainingPairs=50-pairs, missingFits=missing, partialFits=partial,
                  awaitingFinalization=sum(r["checkpointEpochs"] == 40 for r in rows),
                  finalizedEpochs=40*fits, checkpointEpochs=epochs, remainingEpochs=4000-40*fits-epochs,
                  epochsWithTiming=timed, epochsWithoutTiming=untimed, finalReceipts=receipts,
                  sameEpochGaps=gaps, candidateForJoin=fits == 100 and receipts == 5 and gaps == 0)
    return dict(schema=SCHEMA, protocol=PROTOCOL, binding=lock, inspectorSha256=inspector,
                joinSha256=JOIN, folds=rows, totals=totals)


def compact(value):
    return json.dumps(value, allow_nan=False, sort_keys=True, separators=(",", ":")).encode()


def encode(result):
    digest = sha256(compact(result)).hexdigest()
    data = compact(dict(**result, sha256=digest)) + b"\n"
    ensure(len(data) <= 16384, "Unexpected aggregate size")
    return data


def safe_file(path, limit):
    rehearsal.private(path)
    stat = path.stat()
    ensure(path.is_file() and stat.st_nlink == 1 and 0 < stat.st_size < limit, "Unsafe file")


def document(path):
    safe_file(path, 32768)
    raw = path.read_bytes()
    body = json.loads(raw)
    ensure(raw == json.dumps(body, sort_keys=True, indent=2, allow_nan=False).encode() + b"\n",
           "Unexpected or noncanonical receipt")
    return body


def manifest(root, lock):
    """Private comparison only. Neither file hashes nor names leave the reader."""
    ensure({p.name for p in root.iterdir()} == {f"fold-{i}" for i in join.FOLDS}, "Five folds required")
    inventory = []
    for fold in join.FOLDS:
        folder = root/f"fold-{fold}"
        ckpt = folder/"checkpoints"
        block.layout(ckpt, fold)
        files = {}
        for file in ckpt.iterdir():
            safe_file(file, 1_000_000)
            files[file.name] = block.digest(file)
        names = sorted(p.name for p in folder.iterdir())
        records = [n for n in names if re.fullmatch(r"block-[0-9]{19}\.json", n)]
        ensure(len(records) <= 1000 and sorted(records+["binding.json", "checkpoints"]) == names,
               "Unexpected fold artifact")
        ensure(compact(document(folder/"binding.json")) == compact(dict(lock, fold=fold)), "Fold binding drift")
        inventory.append((files, [(n, document(folder/n)) for n in records]))
    return inventory


def inventory(training, root, evidence):
    # The pinned readers require NumPy. No Torch import, loss replay or fitting.
    import eeg_fold_audit as folds
    import eeg_fit_audit as fits
    import eeg_recovery as recovery
    import eeg_training_cache as cache
    ensure(fits.WINDOWS == WINDOWS and fits.PROTOCOL == PROTOCOL and cache.PIN == rehearsal.PIN,
           "Protocol changed")
    paths = [root/f"fold-{i}"/"checkpoints" for i in join.FOLDS]
    references = None
    if any(n.endswith(".epoch.npz") for files, _ in evidence for n in files):
        references = recovery.tags(cache.load(training, mapped=True))
    rows = []
    for fold, path, (files, receipts) in zip(join.FOLDS, paths, evidence, strict=True):
        finished, partial = set(), {}
        for name in files:
            if name.endswith(".epoch.npz"):
                task = name.removesuffix(".epoch.npz")
                window, seed = task.split("-")
                tag = dict(references[window], seed=int(seed))
                partial[task] = recovery.partial(recovery.read(path/name), tag)[0]
            else:
                finished.add(name.removesuffix(".npz"))
        # Do not silently let a completed fit hide a leftover epoch file.
        row = describe(fold, finished, partial, [v for _, v in receipts])
        checked = folds.audit(training, path)["rows"]
        for item in checked:
            pairs = row["pairs"] if item["fold"] == fold else 0
            extra = row["fits"] % 2 if item["fold"] == fold else 0
            ensure((item["pairs"], item["pre"], item["post"]) == (pairs, pairs+extra, pairs),
                   "Fold inventory mismatch")
        rows.append(row)
    # Check for repeated selected tensor states even across separate folds.
    audit = fits.audit(*paths)
    ensure(audit["pairedByFold"] == [r["pairs"] for r in rows] and
           audit["verified"] == dict(pre=sum((r["fits"]+1)//2 for r in rows),
                                      post=sum(r["pairs"] for r in rows)), "Cross-fold inventory mismatch")
    return rows


def inspect(training, root):
    expected, inspector = binding()
    import eeg_continue as blocks
    for path in (training.parent, root):
        rehearsal.private(path)
        ensure(path.is_dir(), "Private directories required")
    safe_file(training, 70_000_000)
    join.distinct([training, root])
    def cache_stamp():
        s = training.stat()
        return s.st_dev, s.st_ino, s.st_size, s.st_ctime_ns, s.st_mtime_ns
    initial = cache_stamp()
    with ExitStack() as locks:
        # Acquire all locks before reading a single fold. Never wait for a writer.
        locks.enter_context(blocks.lease(root))
        for fold in join.FOLDS:
            parent = root/f"fold-{fold}"
            for path in (parent, parent/"checkpoints"):
                rehearsal.private(path)
                ensure(path.is_dir(), "Missing folder")
                locks.enter_context(blocks.lease(path))
        before = manifest(root, expected)
        rows = inventory(training, root, before)
        ensure(cache_stamp() == initial and compact(manifest(root, expected)) == compact(before)
               and binding() == (expected, inspector), "Changed inputs")
        return report(rows, expected, inspector)


def offline(event, _args):
    if event in {"socket.connect", "socket.bind", "socket.sendto", "socket.getaddrinfo", "subprocess.Popen"}:
        raise PermissionError("Offline inspection only")


def main():
    import resource
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"
    sys.addaudithook(offline)
    ensure(sys.platform == "linux" and sys.flags.isolated and sys.dont_write_bytecode and
           len(os.sched_getaffinity(0)) == 1 and len(sys.argv) == 3,
           "Use one CPU and python -I -B with a development cache and five-fold workspace")
    result = inspect(Path(sys.argv[1]), Path(sys.argv[2]))
    sys.stdout.buffer.write(encode(result))
    return 0 if result["totals"]["candidateForJoin"] else 2


if __name__ == "__main__":
    try:
        code = main()
    except Exception:
        sys.exit("No snapshot. Check writer locks, permissions, source pins, all five folders and receipt consistency.")
    raise SystemExit(code)
