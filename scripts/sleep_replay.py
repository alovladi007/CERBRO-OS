"""Stream a complete local Sleep Cassette evaluation. No fitting or per-person output."""
import argparse
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path

import numpy as np

from physionet_fetch import ensure, private
import sleep_cassette as release

METHODS = ("eeg", "eog", "combined", "progress")
MASKS = ("full", "sleepContext")
SCRIPT = Path(__file__).with_name("sleep_study.py")
LOCK = SCRIPT.with_name("sleep-epochs.sha256")


def cache_id():
    return sha256(SCRIPT.read_bytes() + Path(release.__file__).read_bytes() + LOCK.read_bytes()
                  + version("scikit-learn").encode() + np.__version__.encode()).hexdigest()


def read_predictions(path):
    ensure(path.is_file() and not path.is_symlink() and 32 < path.stat().st_size <= 500032,
           "Incomplete prediction cache")
    data = path.read_bytes()
    ensure(sha256(data[32:]).digest() == data[:32], "Damaged predictions")
    values = np.frombuffer(data, dtype=np.uint8, offset=32)
    ensure(np.all(values < 5), "Unexpected predicted class")
    return values


def collect(root, *, paired=False):
    """Optionally count four correctness bits on aligned epochs before reducing to matrices."""
    root = private(root)
    prefix = cache_id()
    # Fail closed before reading any feature data or calculating performance.
    predictions = [{m: read_predictions(root / f"{prefix}-{fold}-{m}.pred") for m in METHODS}
                   for fold in range(5)]
    index = root / "index"
    ensure(index.is_file() and not index.is_symlink() and index.stat().st_size < 100000, "Invalid inventory")
    pairs = release.inventory(index.read_bytes())
    groups = sorted({night[:5] for night in pairs},
                    key=lambda k: sha256(b"cerbro-sleep-v1|" + k.encode("ascii")).digest())
    rank = {k: i for i, k in enumerate(groups)}
    matrices = {mask: {m: np.zeros((78, 5, 5), dtype=np.int64) for m in METHODS} for mask in MASKS}
    if paired:
        joint = {mask: np.zeros((78, 5, 1 << len(METHODS)), dtype=np.int64) for mask in MASKS}
    used = [0]*5
    digest = sha256()
    for night, spec in pairs.items():
        person = rank[night[:5]]
        fold = person % 5
        path = release.cache_path(root, spec)
        ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 2000000, "Unsafe cache")
        with np.load(path, allow_pickle=False) as row:
            for k in ("x", "y", "progress", "window", "audit"):
                a = np.ascontiguousarray(row[k])
                digest.update(f"{k}|{a.shape}|{a.dtype.str}|".encode())
                digest.update(a.tobytes())
            y = row["y"].astype(np.int64)
            context = row["window"]
        ensure(y.ndim == 1 and context.shape == y.shape and context.dtype == bool and
               np.all((0 <= y) & (y < 5)), "Invalid reference labels")
        start = used[fold]
        used[fold] += len(y)
        if paired:
            correct = np.zeros(len(y), dtype=np.uint8)
        for bit, m in enumerate(METHODS):
            pred = predictions[fold][m][start:used[fold]]
            ensure(len(pred) == len(y), "Too few predictions")
            if paired:
                correct |= (pred == y).astype(np.uint8) << bit
            for name, take in (("full", slice(None)), ("sleepContext", context)):
                np.add.at(matrices[name][m][person], (y[take], pred[take]), 1)
        if paired:
            for name, take in (("full", slice(None)), ("sleepContext", context)):
                np.add.at(joint[name][person], (y[take], correct[take]), 1)
    ensure(digest.hexdigest() == LOCK.read_text().strip(), "Feature digest mismatch")
    for fold, count in enumerate(used):
        ensure(all(len(p) == count for p in predictions[fold].values()), "Unused predictions")
        ensure(np.all(matrices["full"]["eeg"][fold::5].sum(axis=(0, 2)) > 0), "Absent reference class")
    folds = [dict(people=len(groups[f::5]), epochs=count) for f, count in enumerate(used)]
    return (matrices, folds, joint) if paired else (matrices, folds)


def scores(matrix):
    """Compute the published four pooled statistics directly from counts."""
    true = matrix.sum(axis=-1)
    called = matrix.sum(axis=-2)
    total = true.sum(axis=-1)
    hits = matrix.diagonal(axis1=-2, axis2=-1)
    ensure(np.all(true > 0), "Reference stage missing")
    observed = hits.sum(axis=-1)/total
    expected_count = (true*called).sum(axis=-1)/total
    return dict(accuracy=observed, macroF1=(hits/((true+called)*.5)).mean(axis=-1),
                balanced=(hits/true).mean(axis=-1),
                kappa=(hits.sum(axis=-1)-expected_count)/(total-expected_count))


def summary(matrices, repeats=10000):
    """Use participant multiplicities, keeping the same draw across models and nights."""
    n = len(matrices["eeg"])
    ensure(all(a.shape == (n, 5, 5) and np.all(a >= 0) for a in matrices.values()),
           "Invalid participant confusion dimensions")
    labels = matrices["eeg"].sum(axis=-1)
    ensure(all(np.array_equal(a.sum(axis=-1), labels) for a in matrices.values()), "Inconsistent support")
    rng = np.random.default_rng(818)
    samples = {m: {k: [] for k in scores(a.sum(axis=0))} for m, a in matrices.items()}
    for start in range(0, repeats, 250):
        draws = rng.integers(n, size=(min(250, repeats-start), n))
        weights = np.stack([np.bincount(row, minlength=n) for row in draws])
        for m, a in matrices.items():
            pooled = (weights @ a.reshape(n, 25)).reshape(-1, 5, 5)
            for k, values in scores(pooled).items():
                samples[m][k].append(values)
    models = {}
    boot = {}
    for m, a in matrices.items():
        c = a.sum(axis=0)
        boot[m] = {k: np.concatenate(v) for k, v in samples[m].items()}
        models[m] = dict(confusion=c.tolist(), **{k:float(v) for k,v in scores(c).items()},
                         bootstrap95={k:interval(v) for k,v in boot[m].items()})
    differences = {}
    for a, b in (("combined","eeg"), ("eeg","eog"), ("eeg","progress")):
        differences[a+"-"+b] = dict(change=models[a]["macroF1"]-models[b]["macroF1"],
                                     bootstrap95=interval(boot[a]["macroF1"]-boot[b]["macroF1"]))
    return dict(epochs=int(labels.sum()), models=models, differences=differences)


def interval(x):
    return np.percentile(x, [2.5,97.5]).tolist()


def replay(root):
    return report(*collect(root))


def report(matrices, folds):
    return dict(schema="cerbro-sleep-replay-v1", folds=folds, protocol=release.PROTOCOL,
                featuresSha256=LOCK.read_text().strip(), cacheVersion=cache_id(),
                **{k:summary(v) for k,v in matrices.items()},
                attribution="Kemp (2013), Sleep-EDF Expanded 1.0.0, PhysioNet, doi:10.13026/C2X676, ODC-By 1.0.",
                limitations="Reuses local predictions. Conditional intervals exclude refitting uncertainty. "
                            "The sleep context depends on reference labels. Research use only.")


def compare(result, reference):
    ensure(reference["schema"] == "cerbro-sleep-cassette-v1" and
           all(result[k] == reference[k] for k in ("protocol","featuresSha256","folds")), "Wrong reference")
    for subset in MASKS:
        current, expected = result[subset], reference[subset]
        ensure(current["epochs"] == expected["epochs"], "Different epoch counts")
        for method in METHODS:
            a, b = current["models"][method], expected["models"][method]
            np.testing.assert_array_equal(a["confusion"], b["confusion"])
            for stat in ("accuracy", "macroF1", "balanced", "kappa"):
                for x, y in ((a[stat], b[stat]), (a["bootstrap95"][stat], b["bootstrap95"][stat])):
                    np.testing.assert_allclose(x, y, atol=1e-12, rtol=0, equal_nan=False)
        for pair, diff in current["differences"].items():
            for k, v in diff.items():
                np.testing.assert_allclose(v, expected["differences"][pair][k], atol=1e-12, rtol=0, equal_nan=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    result = replay(args.root)
    if args.compare:
        compare(result, json.loads(args.compare.read_text()))
        result["referenceMatched"] = True
    print(json.dumps(result, indent=2, sort_keys=True, allow_nan=False))
