"""Assess finite-draw sensitivity of two frozen timing estimands without exporting people."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np
import imagery_overlap as study
import imagery_uncertainty as prior
from physionet_fetch import ensure

BLOCKS, REPEATS, SEED = 100, 10000, 20261221


def module(name, symbol):
    text = (study.ROOT/"web/lib"/name).read_text(encoding="utf-8")
    return json.loads(text.split("export const "+symbol+" = ", 1)[1].strip().removesuffix(";"))


def percentiles(values):
    ensure(values.ndim == 1 and len(values) >= 2 and np.isfinite(values).all(), "Invalid estimates")
    ordered = np.sort(values)
    result = []
    for q in (.025, .975):
        i, d = divmod(q*(len(values)-1), 1)
        result.append(float((1-d)*ordered[int(i)]+d*ordered[int(i)+1]))
    np.testing.assert_allclose(result, np.quantile(values, [.025, .975]), rtol=0, atol=1e-14)
    return result


def repeat(delta, counts, blocks=BLOCKS, size=REPEATS):
    n = len(delta)
    ensure(2 <= n <= 109 and counts.shape == (n, 4) and counts.dtype.kind == "i" and
           np.all((counts >= 0) & (counts <= 45)) and np.all((counts.sum(axis=1) > 0) &
           (counts.sum(axis=1) <= 45)) and delta.shape == (n,) and
           np.all(np.abs(delta) <= 1), "Invalid person summaries")
    ensure(type(blocks) is int and 2 <= blocks <= BLOCKS and type(size) is int and
           2 <= size <= REPEATS, "Invalid draw budget")
    rng = np.random.default_rng(SEED)
    net = counts[:, 1]-counts[:, 2]
    support = counts.sum(axis=1)
    samples = np.empty((2, blocks, size))
    for j in range(blocks):
        index = rng.integers(n, size=(size, n))
        weights = np.zeros_like(index)
        np.add.at(weights, (np.arange(size)[:, None], index), 1)
        balanced = delta[index].mean(axis=1)
        pooled = net[index].sum(axis=1)/support[index].sum(axis=1)
        np.testing.assert_allclose(balanced, weights@delta/n, atol=1e-14, rtol=0)
        np.testing.assert_array_equal(pooled, (weights@net)/(weights@support))
        samples[:, j] = balanced, pooled
    out = {}
    for name, values, point in zip(("balanced", "pooled"), samples,
                                   (delta.mean(), net.sum()/support.sum()), strict=True):
        limits = np.array([percentiles(block) for block in values])
        out[name] = dict(value=float(point), bootstrap95=percentiles(values.ravel()),
                         lowerRange=[float(limits[:, 0].min()), float(limits[:, 0].max())],
                         upperRange=[float(limits[:, 1].min()), float(limits[:, 1].max())],
                         includeZero=int(((limits[:, 0] <= 0) & (limits[:, 1] >= 0)).sum()))
    return out


def replay(root):
    ref = study.reference()
    train, held = study.groups(root, ref)
    clusters = {k: [] for k in study.METHODS}
    checked = study.checked_report(train, held, ref, clusters=clusters)
    prior.confirm(checked, module("imagery-pairs-evidence.mjs", "measured"))
    prior.confirm(prior.estimate(clusters), module("imagery-intervals-evidence.mjs", "intervals"))
    _, _, values = study.summarize(train, held)
    delta = np.subtract(values["post"], values["pre"])
    transfer = module("eeg-transfer-evidence.mjs", "evidence")
    for seed, expected in ((412, ref["differences"]["timing"]),
                           (742, transfer["sourceTest"]["differences"]["post-pre"])):
        index = np.random.default_rng(seed).integers(len(delta), size=(REPEATS, len(delta)))
        prior.confirm(dict(change=float(delta.mean()), bootstrap95=percentiles(delta[index].mean(axis=1))),
                      expected)
    result = repeat(delta, np.array(clusters["timing"]))
    return dict(schema="cerbro-imagery-resampling-v1", protocol=ref["protocol"], indexSha256=study.PIN,
                participants=len(delta), trials=ref["testTrials"], attribution=ref["attribution"],
                doi=ref["doi"], license=ref["license"], blocks=BLOCKS, perBlock=REPEATS, seed=SEED,
                estimates=result)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        print(json.dumps(replay(args.root), allow_nan=False, indent=2))
    except (ValueError, AssertionError, RuntimeError, TypeError, OSError, ImportError, KeyError, IndexError):
        sys.exit("Stopped. Check the private original release, previous computations and environment.")
