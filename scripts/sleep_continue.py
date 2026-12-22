"""Continue the original Sleep Cassette replay with bounded private work units."""
import argparse
from importlib.metadata import version
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from time import monotonic

import numpy as np
import scipy

from eeg_continue import lease
from physionet_fetch import ensure, private
import sleep_cassette as release
import sleep_overlap


def pinned():
    ref = sleep_overlap.published()
    source = sleep_overlap.original
    ensure(ref["protocol"] == release.PROTOCOL and ref["indexSha256"] == release.INDEX and
           ref["featuresSha256"] == source.LOCK.read_text().strip(), "Study commitments differ")
    ensure(ref["versions"] == dict(numpy=np.__version__, scipy=scipy.__version__,
                                   sklearn=version("scikit-learn")), "Use the original environment")
    expected = [source.SCRIPT, Path(release.__file__), source.LOCK]
    ensure(ref["sha256"] == {p.name: sha256(p.read_bytes()).hexdigest() for p in expected},
           "Original study source changed")


def publish(root, destination, data):
    with NamedTemporaryFile(dir=root, delete=False) as tmp:
        tmp.write(data)
    try:
        os.link(tmp.name, destination)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def acquire(root, nights, workers, stop):
    index = root/"index"
    if not index.exists():
        ensure(nights > 0 and not index.is_symlink() and not stop(), "Private index needed")
        raw = release.fetch("SHA256SUMS.txt", release.INDEX)
        release.inventory(raw)
        publish(root, index, raw)
    ensure(index.is_file() and not index.is_symlink() and index.stat().st_size < 100000, "Unsafe index")
    pairs = release.inventory(index.read_bytes())
    missing = []
    for spec in pairs.values():
        file = release.cache_path(root, spec)
        ensure(not file.is_symlink(), "Unsafe feature path")
        if file.exists():
            ensure(file.is_file() and 0 < file.stat().st_size < 2000000, "Invalid cache")
        else:
            missing.append(spec)

    def process(spec):
        if stop():
            return 0
        release.process(root, spec)
        return 1

    with ThreadPoolExecutor(max_workers=workers) as pool:
        count = sum(pool.map(process, missing[:nights]))
    return len(pairs)-len(missing)+count


class Pause(Exception):
    pass


def train(root, files, budget, stop, *, tree_workers=1, reverse=False):
    import sleep_batches as batches
    import sleep_study as study
    prefix = batches.version()
    remaining = budget
    completed = 0
    for fold in (reversed(range(5)) if reverse else range(5)):
        n = sum(n for _, f, n in files if f == fold)
        for method in (reversed(study.METHODS) if reverse else study.METHODS):
            path = root/f"{prefix}-{fold}-{method}.pred"
            partial = path.with_suffix(".partial.npz")
            ensure(not path.is_symlink() and not partial.is_symlink(), "Unsafe output")
            if path.exists():
                study.predict(None, None, range(n), path)
                completed += 1
                continue
            if not remaining or stop():
                continue

            def save(file, key, part, total):
                nonlocal remaining
                batches.write_state(file, key, part, total)
                remaining -= 1
                if part < batches.TREES and (not remaining or stop()):
                    raise Pause()

            try:
                post = batches.forest(*batches.design(files, fold, method), partial, path.name, save,
                                      tree_workers=tree_workers)
            except Pause:
                continue
            data = np.argmax(post, axis=1).astype(np.int8).tobytes()
            ensure(len(data) == n, "Incorrect fold size")
            publish(root, path, sha256(data).digest()+data)
            study.predict(None, None, range(n), path)
            partial.unlink(missing_ok=True)
            completed += 1
    return completed, budget-remaining


def run(root, nights=0, workers=1, budget=0, seconds=None, *, tree_workers=1, reverse=False):
    ensure(type(tree_workers) is int and 1 <= tree_workers <= 5 and type(reverse) is bool,
           "Invalid training settings")
    ensure(type(nights) is int and 0 <= nights <= 153 and type(workers) is int and workers in (1, 2)
           and type(budget) is int and 0 <= budget <= 600, "Invalid work budget")
    ensure(seconds is None or (type(seconds) is int and seconds > 0), "Use positive seconds")
    deadline = monotonic()+seconds if seconds else None
    def stop():
        return deadline is not None and monotonic() >= deadline

    root = private(root)
    with lease(root):
        pinned()
        count = acquire(root, nights, workers, stop)
        status = dict(schema="cerbro-sleep-progress-v1", cachedNights=count, featureDigestVerified=False,
                      completePredictions=None, newBatches=0)
        if count == 153:
            # Only load the training stack when all feature files exist.
            import sleep_batches as batches
            ensure(batches.sklearn.__version__ == version("scikit-learn"), "Loaded training version changed")
            files = batches.files_and_lengths(root)
            ensure(len(files) == 153 and sum(row[2] for row in files) == 408916, "Unexpected cohort")
            completed, spent = train(root, files, budget, stop, tree_workers=tree_workers, reverse=reverse)
            status.update(featureDigestVerified=True, completePredictions=completed, newBatches=spent)
        return status


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--nights", type=int, default=0, help="Maximum missing pairs to download, default offline")
    parser.add_argument("--workers", type=int, default=1, help="One or two acquisition workers")
    parser.add_argument("--tree-workers", type=int, default=1, help="Local fit threads per batch, 1 to 5")
    parser.add_argument("--reverse", action="store_true", help="Visit the original fits in reverse order")
    parser.add_argument("--batches", type=int, default=0, help="Maximum new five-tree batches, default no training")
    parser.add_argument("--seconds", type=int, help="Stop scheduling new work after this time")
    args = parser.parse_args()
    try:
        report = run(args.cache, args.nights, args.workers, args.batches, args.seconds,
                     tree_workers=args.tree_workers, reverse=args.reverse)
        print(json.dumps(report, allow_nan=False, indent=2))
        raise SystemExit(0 if report["completePredictions"] == 20 else 1)
    except (ValueError, RuntimeError, OSError, TypeError, AssertionError, KeyError):
        sys.exit("Stopped. Check private files, availability and the pinned environment.")
