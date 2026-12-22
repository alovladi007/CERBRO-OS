"""Aggregate same-epoch sleep errors and person-cluster intervals after a complete replay."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np

from physionet_fetch import ensure
import sleep_replay as original

REFERENCE = Path(__file__).resolve().parents[1]/"web/lib/sleep-evidence.mjs"
PAIRS = (("eeg", "combined"), ("eog", "eeg"), ("progress", "eeg"))
FIELDS = ("bothCorrect", "corrected", "lost", "bothWrong")
DRAWS, SEED = 10000, 818


def published():
    source = REFERENCE.read_text(encoding="utf-8").split("export const evidence = ", 1)[1]
    return json.loads(source.strip().removesuffix(";"))


def validate(matrices, joint):
    ensure(set(joint) == set(matrices) == set(original.MASKS), "Unexpected subset")
    for scope, hits in joint.items():
        ensure(hits.dtype == np.int64 and hits.shape == (78, 5, 16) and np.all(hits >= 0)
               and np.all(hits <= 500000), "Unexpected joint table")
        support = hits.sum(axis=2)
        ensure(set(matrices[scope]) == set(original.METHODS), "Missing methods")
        for bit, key in enumerate(original.METHODS):
            m = matrices[scope][key]
            ensure(m.shape == (78, 5, 5) and np.all(m >= 0) and
                   np.array_equal(support, m.sum(axis=2)), "Different reference support")
            right = hits[:, :, (np.arange(16) & (1 << bit)) != 0].sum(axis=2)
            ensure(np.array_equal(right, np.diagonal(m, axis1=1, axis2=2)), "Inconsistent paired hits")
    outside = joint["full"] - joint["sleepContext"]
    ensure(np.all(outside >= 0) and np.all(outside[:, 1:] == 0) and outside.sum() > 0,
           "Unexpected context complement")
    return dict(**joint, outside=outside)


def collapse(hist, a, b):
    """Marginalize the other two bits without losing the pairing of the selected methods."""
    ensure((a, b) in PAIRS, "Unknown comparison")
    patterns = np.arange(16)
    first = (patterns & (1 << original.METHODS.index(a))) > 0
    second = (patterns & (1 << original.METHODS.index(b))) > 0
    indicators = np.column_stack((first & second, ~first & second, first & ~second, ~first & ~second))
    return hist @ indicators.astype(np.int64)


def estimate(counts, repeats=DRAWS):
    """Count each person once across both nights for sampling. Return no participant rows."""
    ensure(counts.ndim == 3 and counts.shape[1:] == (5, 4) and counts.dtype == np.int64 and
           np.all((counts >= 0) & (counts <= 500000)), "Invalid paired counts")
    by_person = counts.sum(axis=1)
    totals = by_person.sum(axis=1)
    active = totals > 0
    n = int(active.sum())
    ensure(n >= 2 and type(repeats) is int and 1 <= repeats <= DRAWS, "Insufficient participants or draws")
    numerators = by_person[active, 1:3]
    denominators = totals[active]
    delta = (numerators[:, 0]-numerators[:, 1])/denominators

    def stats(weights):
        rates = (weights@numerators)/(weights@denominators)[:, None]
        return np.column_stack((rates, rates[:, 0]-rates[:, 1], weights@delta/n))

    rng = np.random.default_rng(SEED)
    draws = []
    for start in range(0, repeats, 250):
        indices = rng.integers(n, size=(min(250, repeats-start), n))
        weights = np.stack([np.bincount(row, minlength=n) for row in indices])
        draws.append(stats(weights))
    observed = stats(np.ones((1, n), dtype=np.int64))[0]
    limits = np.quantile(np.concatenate(draws), [.025, .975], axis=0).T
    keys = ("correctionRate", "lossRate", "pooledChange", "personMeanChange")
    summary = {key: dict(value=float(value), bootstrap95=ci.tolist())
               for key, value, ci in zip(keys, observed, limits, strict=True)}
    return dict(people=n, windows=int(totals.sum()),
                stages=[dict(zip(FIELDS, row, strict=True)) for row in counts.sum(axis=0).tolist()],
                **summary)


def generate(root):
    matrices, folds, joint = original.collect(root, paired=True)
    ref = published()
    # Checks all 8 confusion matrices, 32 baseline metrics and their intervals,
    # the six macro-F1 contrasts, fold counts and ordered feature commitment.
    original.compare(original.report(matrices, folds), ref)
    groups = validate(matrices, joint)
    result = {}
    for name, table in groups.items():
        result[name] = {b+"-"+a: estimate(collapse(table, a, b)) for a, b in PAIRS}
    return dict(schema="cerbro-sleep-pairs-v1", protocol=ref["protocol"],
                featuresSha256=ref["featuresSha256"], stages=ref["stages"],
                attribution=ref["attribution"], doi=ref["doi"], license=ref["license"],
                bootstrap=dict(seed=SEED, draws=DRAWS, unit="participant"), scopes=result)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(generate(args.cache), indent=2, sort_keys=True, allow_nan=False))
    except (ValueError, RuntimeError, AssertionError, KeyError, OSError, ImportError, IndexError):
        sys.exit("Stopped before export. Check trusted local caches and the fixed sleep study release.")
