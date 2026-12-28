"""Cross-check aggregate paired correctness against a completed frozen encoder replay."""
import argparse
import json
import math
from pathlib import Path
import sys
from unittest.mock import patch

import numpy as np

from physionet_fetch import ensure


def verify(groups, probabilities, spatial, report):
    labels = np.array([r["label"] for rows in groups for r in rows])
    n = len(groups)
    ensure(n == report["participants"] and len(labels) == report["trials"] and
           spatial.shape == labels.shape and set(spatial) <= {-1, 1} and
           all({r["label"] for r in g} == {-1, 1} for g in groups), "Invalid paired design")
    calls = {"spatial": spatial}
    for window in ("pre", "post"):
        p = probabilities[window]
        ensure(p.shape == (50, len(labels)) and np.all((p >= 0) & (p <= 1)), "Invalid probability")
        calls[window] = np.array([1 if math.fsum(col) >= 25 else -1 for col in p.T])
        ensure(np.array_equal(calls[window] == 1, p.mean(axis=0) >= .5), "Ambiguous threshold")

    # Give each participant equal weight and each class half of that person's weight.
    owner = np.repeat(np.arange(n), list(map(len, groups)))
    cell = 2*owner + (labels == 1)
    sizes = np.bincount(cell, minlength=2*n)
    indices = np.random.default_rng(742).integers(n, size=(10000, n))
    multiplicities = np.stack([np.bincount(row, minlength=n) for row in indices])

    def check(values, item, field):
        bounds = np.quantile(multiplicities @ values / n, [.025, .975])
        ensure(abs(values.mean()-item[field]) < 1e-12 and
               np.allclose(bounds, item["bootstrap95"], atol=1e-12, rtol=0), "Estimate drift")

    hits = {}
    for key, call in calls.items():
        hits[key] = call == labels
        pooled = np.bincount(2*(labels == 1)+(call == 1), minlength=4).reshape(2, 2)
        item = report["models"][key]
        ensure(pooled.tolist() == item["confusion"], "Confusion mismatch")
        rates = np.bincount(cell, weights=hits[key], minlength=2*n)/sizes
        check(rates.reshape(n, 2).mean(axis=1), item, "balancedAccuracy")

    output = {}
    for baseline in ("pre", "spatial"):
        a, b = hits["post"], hits[baseline]
        masks = (a & b, a & ~b, ~a & b, ~a & ~b)
        counts = np.stack([np.bincount(cell[m], minlength=2*n) for m in masks])
        ensure(np.array_equal(counts.sum(axis=0), sizes), "Nonexclusive joint table")
        change = ((counts[1]-counts[2])/sizes).reshape(n, 2).mean(axis=1)
        key = "post-"+baseline
        check(change, report["differences"][key], "change")
        output[key] = dict(zip(("bothCorrect", "corrected", "lost", "bothWrong"),
                               counts.sum(axis=1).tolist(), strict=True))
    return output


def run(args):
    import eeg_encoder_score as scorer
    scorer.enc.setup()
    assess, summarize = scorer.eeg.assess, scorer.summarize
    pending, results = [], []

    def capture(training, held, models):
        ensure(models == ("spatial",) and not pending, "Unexpected baseline")
        col = scorer.eeg.column
        calls = scorer.eeg.decode(col(training, "spatial"), col(training, "label"), col(held, "spatial"))
        pending.append((held, calls))
        return assess(training, held, models)

    def compare(groups, predictions, spatial):
        original, calls = pending.pop()
        ensure(groups is original, "Unmatched cohorts")
        report = summarize(groups, predictions, spatial)
        results.append(verify(groups, predictions, calls, report))
        return report

    # Observe a fresh execution without editing the pinned scoring module.
    with patch.object(scorer.eeg, "assess", capture), patch.object(scorer, "summarize", compare):
        replay = scorer.analyze(args.phys, args.graz, args.cho, args.checkpoints, args.training_cache,
                                args.graz_json, args.cho_json, mapped=True)
    ensure(not pending and replay == json.loads(args.report.read_bytes()), "Replay changed")
    return dict(zip(replay["studies"], results, strict=True))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("phys", "graz", "cho", "checkpoints", "training_cache", "graz_json", "cho_json", "report"):
        parser.add_argument(key, type=Path)
    try:
        print(json.dumps(run(parser.parse_args()), allow_nan=False, indent=2))
    except Exception:
        sys.exit("No joint results. Check the original private inputs and frozen replay.")
