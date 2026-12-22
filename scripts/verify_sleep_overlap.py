"""Check paired sleep outcomes by direct comparison of fold predictions and grouped resampling."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np

from physionet_fetch import ensure, private
import sleep_overlap as paired


def independent_counts(truth, predictions, groups, context):
    """Aggregate every eligible window once by reference, person and correctness pair."""
    n = len(truth)
    ensure(truth.shape == groups.shape == context.shape == (n,) and context.dtype == bool
           and np.isin(truth, range(5)).all() and np.isin(groups, range(78)).all()
           and np.all(truth[~context] == 0), "Reference or scope mismatch")
    ensure(set(predictions) == {"eeg", "eog", "combined", "progress"} and all(
        column.shape == (n,) and np.isin(column, range(5)).all()
        for column in predictions.values()), "Incomplete comparison")
    scopes = {}
    for name, mask in (("full", np.ones(n, bool)), ("sleepContext", context), ("outside", ~context)):
        result = {}
        for first, second in (("eeg", "combined"), ("eog", "eeg"), ("progress", "eeg")):
            a, b = (predictions[k][mask] == truth[mask] for k in (first, second))
            cell = np.where(a, np.where(b, 0, 2), np.where(b, 1, 3))
            index = 20*groups[mask].astype(np.int64)+4*truth[mask]+cell
            result[second+"-"+first] = np.bincount(index, minlength=78*20).reshape(78, 5, 4)
        scopes[name] = result
    return scopes


def direct_rates(hist):
    # Draw complete participants by direct indexing, separately from the
    # multiplicity-matrix implementation in sleep_overlap.py.
    counts = hist.sum(axis=1)
    counts = counts[counts.sum(axis=1) > 0]
    n = len(counts)
    ensure(2 <= n <= 78, "Insufficient person support")
    rng = np.random.default_rng(818)
    results = []
    for i in range(100):
        ids = rng.integers(0, n, (100, n))
        if i == 0:
            ids = np.vstack((np.arange(n), ids))
        sampled = counts[ids]
        size = sampled.sum(axis=2)
        gain, loss = sampled[:, :, 1], sampled[:, :, 2]
        total = size.sum(axis=1)
        results.append(np.column_stack((gain.sum(axis=1)/total, loss.sum(axis=1)/total,
            (gain-loss).sum(axis=1)/total, ((gain-loss)/size).mean(axis=1))))
    values = np.vstack(results)
    limits = np.percentile(values[1:], [2.5, 97.5], axis=0)
    names = ("correctionRate", "lossRate", "pooledChange", "personMeanChange")
    return dict(people=n, windows=int(counts.sum()), stages=[
        dict(bothCorrect=a, corrected=b, lost=c, bothWrong=d) for a, b, c, d in hist.sum(axis=0).tolist()
    ], **{key: dict(value=float(values[0, j]), bootstrap95=limits[:, j].tolist())
          for j, key in enumerate(names)})


def check(actual, expected):
    ensure(type(actual) is type(expected), "Unexpected aggregate type")
    if isinstance(expected, dict):
        ensure(actual.keys() == expected.keys(), "Unexpected aggregate fields")
        for key in expected:
            check(actual[key], expected[key])
    elif isinstance(expected, list):
        ensure(len(actual) == len(expected), "Invalid list length")
        for a, b in zip(actual, expected, strict=True):
            check(a, b)
    elif isinstance(expected, float):
        ensure(abs(actual-expected) <= 1e-12, "Participant estimates differ")
    else:
        ensure(actual == expected, "Aggregate mismatch")


def independent(root, prefix, reference):
    import sleep_study as study
    root = private(root)
    rows = study.inputs(root)
    ensure(len(rows) == 153 and study.fingerprint(rows) == reference["featuresSha256"],
           "Unverified feature cache")
    y, groups, context = [np.concatenate([row[k] for row in rows]) for k in ("y", "groups", "window")]
    del rows
    ensure(np.array_equal(np.unique(groups), np.arange(78)), "Missing participant group")
    predictions = {key: np.full(len(y), -1, dtype=np.int8) for key in study.METHODS}
    for fold in range(5):
        take = groups % 5 == fold
        for method in study.METHODS:
            path = root/f"{prefix}-{fold}-{method}.pred"
            ensure(path.is_file() and not path.is_symlink(), "Missing predictions")
            predictions[method][take] = study.predict(None, None, range(int(take.sum())), path)
    tables = independent_counts(y, predictions, groups, context)
    scopes = {s: {k: direct_rates(table) for k, table in subset.items()} for s, subset in tables.items()}
    return dict(schema="cerbro-sleep-pairs-v1", protocol=reference["protocol"],
                featuresSha256=reference["featuresSha256"], stages=["W", "1", "2", "3+4", "R"],
                attribution=reference["attribution"], doi=reference["doi"], license=reference["license"],
                bootstrap=dict(seed=818, draws=10000, unit="participant"), scopes=scopes)


def verified(root):
    first = paired.generate(root)
    second = independent(root, paired.original.cache_id(), paired.published())
    check(first, second)
    return first


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        print(json.dumps(verified(args.cache), allow_nan=False, sort_keys=True, indent=2))
    except (ValueError, AssertionError, RuntimeError, OSError, TypeError, KeyError, IndexError):
        sys.exit("No result exported. Verify the private sleep features, predictions and pinned software.")
