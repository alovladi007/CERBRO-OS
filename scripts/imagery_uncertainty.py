"""Verify paired uncertainty from the original release. Print only aggregate evidence."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np

import imagery_overlap as study
from physionet_fetch import ensure, private

DRAWS = 10000
SEED = 20261220
METRICS = ("correctionRate", "lossRate", "changed", "net")


def bootstrap_weights(n):
    """Tabulate person multiplicities once for every comparison."""
    ensure(20 <= n <= 109, "Invalid group count")
    mask = 2**32-1
    limit = mask//n*n
    state = SEED
    def generate():
        nonlocal state
        while True:
            state ^= (state << 13) & mask
            state ^= state >> 17
            state ^= (state << 5) & mask
            if state <= limit:
                yield (state-1) % n
    indices = np.fromiter(generate(), int, count=n*DRAWS).reshape(DRAWS, n)
    weights = np.zeros_like(indices)
    np.add.at(weights, (np.arange(DRAWS)[:, None], indices), 1)
    return weights


def estimate(clusters):
    n = len(clusters["timing"])
    weights = np.vstack((np.ones(n, dtype=int), bootstrap_weights(n)))
    estimates = {}
    for name in study.METHODS:
        counts = np.asarray(clusters[name])
        cap = 15 if name == "personalization" else 45
        ensure(counts.shape == (n, 4) and counts.dtype.kind in "iu" and
               ((counts >= 0) & (counts <= cap)).all() and
               np.isin(counts.sum(axis=1), np.arange(1, cap+1)).all(), "Invalid counts")
        both, gain, lost, wrong = (weights @ counts).T
        total = both+gain+lost+wrong
        ensure(((gain+wrong > 0) & (both+lost > 0)).all(), "Undefined conditional rate")
        values = (gain/(gain+wrong), lost/(both+lost), (gain+lost)/total, (gain-lost)/total)
        estimates[name] = {key: dict(estimate=float(v[0]),
                           bootstrap95=np.quantile(v[1:], [.025, .975], method="linear").tolist())
                           for key, v in zip(METRICS, values, strict=True)}
    return dict(schema="cerbro-imagery-uncertainty-v1", participants=n,
                seed=SEED, draws=DRAWS, estimates=estimates)


def confirm(actual, expected):
    """Check every field. Only noninteger bootstrap calculations get a tolerance."""
    ensure(type(actual) is type(expected), "Different types")
    if isinstance(expected, dict):
        ensure(actual.keys() == expected.keys(), "Different keys")
        for k in expected:
            confirm(actual[k], expected[k])
    elif isinstance(expected, list):
        ensure(len(actual) == len(expected), "Different lengths")
        for a, b in zip(actual, expected, strict=True):
            confirm(a, b)
    elif isinstance(expected, float):
        ensure(abs(actual-expected) <= 1e-12, "Different estimates")
    else:
        ensure(actual == expected, "Different release summaries")


def verify(path, report):
    private(path.parent)
    ensure(path.is_file() and not path.is_symlink() and 1 <= path.stat().st_size <= 16384,
           "Invalid aggregate")
    def unique(items):
        ensure(len(items) == len(dict(items)), "Duplicate fields")
        return dict(items)
    confirm(json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique), report)


def replay(root):
    ref = study.reference()
    clusters = {key: [] for key in study.METHODS}
    pairs = study.checked_report(*study.groups(root, ref), ref, clusters=clusters)
    source = (study.ROOT/"web/lib/imagery-pairs-evidence.mjs").read_text(encoding="utf-8")
    confirm(pairs, json.loads(source.split("export const measured = ", 1)[1].strip().removesuffix(";")))
    return dict(pairs=pairs, uncertainty=estimate(clusters))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    try:
        result = replay(args.root)
        if args.compare:
            verify(args.compare, result)
        print(json.dumps(result, allow_nan=False, indent=2, sort_keys=True))
    except (ValueError, RuntimeError, OSError, ImportError, KeyError, IndexError, TypeError):
        sys.exit("Verification stopped. Check the release, dependencies and aggregate comparison.")
