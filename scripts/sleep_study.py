"""Five-fold Sleep Cassette evaluation by participant. No per-record outputs."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
import os
import tempfile

import numpy as np
import scipy
import sklearn
from sklearn.ensemble import ExtraTreesClassifier
from sklearn.metrics import confusion_matrix, f1_score, cohen_kappa_score

import sleep_cassette as cassette
from physionet_fetch import ensure, private

METHODS = ("eeg", "eog", "combined", "progress")
LOCK = Path(__file__).with_name("sleep-epochs.sha256")
STAGES = ["W", "1", "2", "3+4", "R"]


def partition(keys):
    people = sorted({k[:5] for k in keys}, key=lambda s: sha256(("cerbro-sleep-v1|"+s).encode()).hexdigest())
    return {k: people.index(k[:5]) for k in keys}


def fingerprint(rows):
    """Commit to ordered validated feature rows, independent of the NPZ wrapper."""
    h = sha256()
    for row in rows:
        for key in ("x", "y", "progress", "window", "audit"):
            a = np.ascontiguousarray(row[key])
            h.update(f"{key}|{a.shape}|{a.dtype.str}|".encode())
            h.update(a.tobytes())
    return h.hexdigest()


def inputs(root):
    root = private(root)
    index = root / "index"
    ensure(not index.is_symlink() and index.is_file() and index.stat().st_size < 100000, "Invalid index")
    pairs = cassette.inventory(index.read_bytes())
    ids = partition(pairs)
    records = []
    for key, spec in pairs.items():
        p = cassette.cache_path(root, spec)
        ensure(p.is_file() and not p.is_symlink() and p.stat().st_size < 2_000_000, "Missing cache")
        with np.load(p, allow_pickle=False) as z:
            row = dict(z)
        n = len(row["y"])
        ensure(row["x"].shape == (n, 3, 12) and np.isfinite(row["x"]).all()
               and np.isin(row["y"], np.arange(5)).all() and row["progress"].shape == (n,)
               and row["window"].dtype == bool and row["window"].shape == (n,)
               and row["audit"][0]-row["audit"][1:].sum() == n, "Epoch mismatch")
        records.append(dict(**row, groups=np.full(n, ids[key])))
    return records


def columns(x, progress):
    return dict(eeg=x[:, :2].reshape(len(x), -1), eog=x[:, 2], combined=x.reshape(len(x), -1),
                progress=progress[:, None])


def metrics(c):
    """Vectorized five-class statistics. Rows are reference stages."""
    total = c.sum(axis=(-2, -1))
    n, m = c.sum(axis=-1), c.sum(axis=-2)
    correct = np.diagonal(c, axis1=-2, axis2=-1)
    ensure(np.all(n > 0), "Reference class absent")
    recall = correct/n
    precision = correct/np.maximum(m, 1)
    f1 = 2*correct/(m+n)
    accuracy = correct.sum(axis=-1)/total
    expected = (n*m).sum(axis=-1)/total**2
    return dict(accuracy=accuracy, balanced=recall.mean(axis=-1), macroF1=f1.mean(axis=-1),
                kappa=(accuracy-expected)/(1-expected), support=n, f1=f1, recall=recall, precision=precision)


def summarize(matrices):
    n = len(matrices["eeg"])
    draws = np.random.default_rng(818).integers(n, size=(10000, n))
    models, samples = {}, {}
    interval = lambda x: np.quantile(x, [.025, .975]).tolist()
    for method, by_person in matrices.items():
        pooled = by_person.sum(axis=0)
        resampled = np.zeros((len(draws), 5, 5), dtype=np.int64)
        for column in draws.T:
            resampled += by_person[column]
        boot = metrics(resampled)
        samples[method] = boot["macroF1"]
        models[method] = dict(confusion=pooled.tolist(),
                              **{k: v.tolist() for k, v in metrics(pooled).items()},
                              bootstrap95={k: interval(boot[k]) for k in ("macroF1", "balanced", "accuracy", "kappa")})
    differences = {}
    for a, b in (("combined", "eeg"), ("eeg", "eog"), ("eeg", "progress")):
        differences[a+"-"+b] = dict(change=models[a]["macroF1"]-models[b]["macroF1"],
                                     bootstrap95=interval(samples[a]-samples[b]))
    return dict(epochs=int(matrices["eeg"].sum()), models=models, differences=differences)


def classifier(n, state):
    return ExtraTreesClassifier(n_estimators=n, min_samples_leaf=10, max_features="sqrt",
                                bootstrap=False, class_weight="balanced", random_state=state, n_jobs=1)


def probabilities(train, labels, test, count=150, batch=10):
    # sklearn takes one int32 seed per tree. Preserve that stream across batches
    # and accumulate probabilities in the original order before one division.
    rng = np.random.RandomState(817)
    total = np.zeros((len(test), 5))
    for start in range(0, count, batch):
        size = min(batch, count-start)
        fitted = classifier(size, rng).fit(train, labels)
        np.testing.assert_array_equal(fitted.classes_, np.arange(5))
        for tree in fitted.estimators_:
            total += tree.predict_proba(test)
        del fitted
    return total/count


def predict(train, labels, test, path):
    if path is not None and path.exists():
        ensure(path.is_file() and not path.is_symlink() and path.stat().st_size == len(test)+32,
               "Invalid prediction cache")
        raw = path.read_bytes()
        ensure(sha256(raw[32:]).digest() == raw[:32], "Prediction cache drift")
        pred = np.frombuffer(raw[32:], dtype=np.int8)
        ensure(np.isin(pred, np.arange(5)).all(), "Invalid predictions")
        return pred
    pred = np.argmax(probabilities(train, labels, test), axis=1).astype(np.int8)
    if path is not None:
        data = pred.tobytes()
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
            tmp.write(sha256(data).digest()+data)
        try:
            os.link(tmp.name, path)
        finally:
            os.unlink(tmp.name)
    return pred


def evaluate(records, cache=None):
    x, y, groups, progress, trimmed = (np.concatenate([r[k] for r in records])
                                       for k in ("x", "y", "groups", "progress", "window"))
    ensure(len(np.unique(groups)) == 78 and len(records) == 153, "Unexpected groups")
    # Tree classifiers internally use float32. Convert once to avoid large temporary copies.
    features = columns(x.astype(np.float32), progress.astype(np.float32))
    del x, progress
    version = sha256(Path(__file__).read_bytes()+Path(cassette.__file__).read_bytes()+
                     LOCK.read_bytes()+sklearn.__version__.encode()+np.__version__.encode()).hexdigest()
    predictions = {k: np.full(len(y), -1, dtype=np.int8) for k in METHODS}
    counts = []
    for fold in range(5):
        train = groups % 5 != fold
        test = ~train
        ensure(set(y[train]) == set(y[test]) == set(range(5)), "Incomplete classes")
        counts.append(dict(people=len(np.unique(groups[test])), epochs=int(test.sum())))
        for method, z in features.items():
            path = cache / f"{version}-{fold}-{method}.pred" if cache else None
            predictions[method][test] = predict(z[train], y[train], z[test], path)
            print(f"Fold {fold+1} {method} complete", file=sys.stderr, flush=True)
    result = {}
    for key, mask in (("full", np.ones(len(y), bool)), ("sleepContext", trimmed)):
        by_person = {}
        for method, pred in predictions.items():
            ensure(np.all(pred >= 0), "Missing predictions")
            c = np.bincount(groups[mask]*25 + y[mask]*5 + pred[mask], minlength=78*25).reshape(78, 5, 5)
            pooled = c.sum(axis=0)
            np.testing.assert_array_equal(pooled, confusion_matrix(y[mask], pred[mask], labels=range(5)))
            np.testing.assert_allclose(metrics(pooled)["macroF1"], f1_score(y[mask], pred[mask], average="macro"))
            np.testing.assert_allclose(metrics(pooled)["kappa"], cohen_kappa_score(y[mask], pred[mask]))
            by_person[method] = c
        result[key] = summarize(by_person)
    return dict(**result, folds=counts)


def analyze(root, resume=False):
    records = inputs(root)
    digest = fingerprint(records)
    ensure(digest == LOCK.read_text().strip(), "Feature cache drift. Check pinned environment and sources.")
    audit = np.sum([r["audit"] for r in records], axis=0)
    return dict(schema="cerbro-sleep-cassette-v1", protocol=cassette.PROTOCOL, files=306,
                participants=78, nights=153, indexSha256=cassette.INDEX, featuresSha256=digest,
                audit=dict(zip(["total", "unknown", "movement", "amplitude"], audit.tolist())),
                stages=STAGES, bands=list(cassette.BANDS), **evaluate(records, private(root) if resume else None),
                sha256={p.name: sha256(p.read_bytes()).hexdigest() for p in
                        (Path(__file__), Path(cassette.__file__), LOCK)},
                versions=dict(numpy=np.__version__, scipy=scipy.__version__, sklearn=sklearn.__version__),
                attribution="Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
                doi="10.13026/C2X676", license="ODC-By 1.0",
                licenseUrl="https://physionet.org/content/sleep-edfx/view-license/1.0.0/",
                limitations="Historical technician ratings. One cohort. The sleep-context subset uses reference labels. "
                            "Research agreement only. No clinical use.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--resume", action="store_true", help="Save and reuse temporary private fold predictions.")
    args = parser.parse_args()
    print(json.dumps(analyze(args.root, args.resume), sort_keys=True, indent=2, allow_nan=False))
