"""Paired incremental EOG gain for two fixed classifiers. Aggregate output only."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np
from physionet_fetch import ensure, private
import sleep_linear as linear
from sleep_linear import paired, cross

PLAN = "c288119604829d321169b31040e143ddd1dd4650"
ROOT = Path(__file__).resolve().parents[1]/"web"/"lib"


def reference(name):
    data = (ROOT/("sleep-"+name+"-evidence.mjs")).read_text()
    return json.loads(data.split("export const evidence = ")[1].strip().removesuffix(";"))


def compare(forest, ridge):
    """Inputs hold paired correctness cells aggregated within each person."""
    ensure(forest.shape == ridge.shape == (78, 4) and all(
        arr.dtype == np.int64 and np.all((arr >= 0) & (arr <= 500000))
        for arr in (forest, ridge)), "Invalid counts")
    counts = forest.sum(axis=1)
    ensure(np.array_equal(counts, ridge.sum(axis=1)), "Different person support")
    keep = counts > 0
    counts = counts[keep]
    n = len(counts)
    ensure(n >= 2, "Insufficient support")
    f, r = (x[keep, 1]-x[keep, 2] for x in (forest, ridge))
    delta = f-r

    def weighted(w):
        denom = w@counts
        return np.column_stack(((w@f)/denom, w@(f/counts)/n,
                                (w@delta)/denom, w@(delta/counts)/n))

    observed = weighted(np.ones((1, n), dtype=int))[0]
    draws = []
    rng = np.random.default_rng(818)
    for _ in range(40):
        index = rng.integers(n, size=(250, n))
        w = np.zeros_like(index)
        np.add.at(w, (np.arange(250)[:, None], index), 1)
        sample = weighted(w)
        # Separate model proportions on exactly the same people in each draw.
        def direct(numerator):
            return np.column_stack((numerator[index].sum(axis=1)/counts[index].sum(axis=1),
                                    (numerator[index]/counts[index]).mean(axis=1)))
        first = direct(f)
        np.testing.assert_allclose(sample, np.column_stack((first, first-direct(r))), rtol=0, atol=1e-12)
        draws.append(sample)
    ci = np.quantile(np.concatenate(draws), [.025, .975], axis=0).T
    fields = ("forestPooled", "forestPerson", "gapPooled", "gapPerson")
    return dict(people=n, epochs=int(counts.sum()), **{
        k:dict(value=float(v), bootstrap95=interval.tolist())
        for k,v,interval in zip(fields, observed, ci, strict=True)})


def run(root):
    root = private(root)
    forest_ref, linear_ref = reference("forest"), reference("linear")
    ensure(forest_ref["featuresSha256"] == linear_ref["featuresSha256"]
           and forest_ref["bootstrap"] == linear_ref["bootstrap"], "Different studies")
    cross.check(cross.verified(root), forest_ref)
    matrices, folds, joint = paired.original.collect(root, paired=True)
    ensure(folds == paired.published()["folds"], "Fold mismatch")
    forest = {s:paired.collapse(hist, "eeg", "combined")
              for s,hist in paired.validate(matrices, joint).items()}
    scopes = {}

    def observe(other, direct):
        for key, table in forest.items():
            ridge = direct[key]["combined-eeg"]
            ensure(np.array_equal(table.sum(axis=2), ridge.sum(axis=2)), "Stage support mismatch")
            for method in ("eeg", "combined"):
                if key != "outside":
                    ensure(np.array_equal(matrices[key][method].sum(axis=2),
                                          other[key][method].sum(axis=2)), "Misaligned people")
            full = compare(table.sum(axis=1), ridge.sum(axis=1))
            for field, base in (("Pooled","pooledChange"),("Person","personMeanChange")):
                a = forest_ref["scopes"][key]["combined-eeg"][base]
                b = linear_ref["scopes"][key]["pairs"]["combined-eeg"][base]
                cross.check(full["forest"+field], a)
                cross.check(full["gap"+field]["value"], a["value"]-b["value"])
            stages = [compare(table[:, i], ridge[:, i]) for i in range(5 if key == "full" else 1)]
            scopes[key] = dict(all=full, stages=stages)

    cross.check(linear.run(root, observe=observe), linear_ref)
    return dict(schema="cerbro-sleep-channels-v1", plan=PLAN, scopes=scopes,
                bootstrap=forest_ref["bootstrap"], attribution=forest_ref["attribution"],
                doi=forest_ref["doi"], license=forest_ref["license"])


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    try:
        print(json.dumps(run(parser.parse_args().cache), allow_nan=False, indent=2))
    except Exception:
        sys.exit("No result released. Check both source studies and their verified local caches.")
