"""Training-center-only model selection with fully refitted stratified resampling."""
import argparse
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import sys

import numpy as np

import connectome_study as fc
from physionet_fetch import private, ensure

PLAN = "c79edbcb77ba3969332bc57d31a16ee13cc468e8"
PENALTIES = ("mean", 1000, 100, 10, 1, .1)
SITES = tuple(range(4))


def candidate_weights(train, target):
    """Map a matrix of training outcomes to all candidates' test predictions."""
    center, sd = train.mean(axis=0), train.std(axis=0)
    sd[sd < 1e-10] = 1
    z, t = (train-center)/sd, (target-center)/sd
    kernel = (z @ z.T)/train.shape[1]
    cross = (t @ z.T)/train.shape[1]
    eig, vectors = np.linalg.eigh(kernel)
    projection = cross @ vectors
    w = (projection[None, :, :] / (eig + np.array(PENALTIES[1:])[:, None, None])) @ vectors.T
    w += (1 - w.sum(axis=2, keepdims=True))/len(train)
    return np.concatenate([np.full((1, len(target), len(train)), 1/len(train)), w])


def loss_path(x, y, a, b):
    w = candidate_weights(x[a], x[b])
    # Average squared error without instantiating all predicted connectomes.
    train = y[a]
    test = y[b]
    gram = train @ train.T / y.shape[1]
    cross = test @ train.T / y.shape[1]
    loss = ((w @ gram - 2*cross)*w).sum(axis=2) + (test*test).mean(axis=1)
    ensure(np.isfinite(loss).all(), "Invalid held-center error")
    return loss


def nested(x, y, indices):
    ensure(len(indices) == 4 and len(x) == len(y) and
           all(len(v) >= 2 for v in indices) and
           all(not np.intersect1d(indices[a], indices[b]).size for a, b in combinations(SITES, 2)),
           "Expected four disjoint cohorts")
    # One two-center fit can predict either remaining center independently.
    validation = np.zeros((4, len(PENALTIES)))
    for test, valid in combinations(SITES, 2):
        a = np.concatenate([indices[i] for i in SITES if i not in (test, valid)])
        b = np.r_[indices[test], indices[valid]]
        loss = loss_path(x, y, a, b)
        split = len(indices[test])
        validation[test] += loss[:, split:].mean(axis=1)/3
        validation[valid] += loss[:, :split].mean(axis=1)/3
    selected = np.argmin(validation, axis=1)
    held = []
    for test in SITES:
        a = np.concatenate([indices[i] for i in SITES if i != test])
        errors = loss_path(x, y, a, indices[test]).mean(axis=1)
        held.append(errors[[0, PENALTIES.index(1), selected[test]]])
    held = np.stack(held)
    base, fixed, chosen = held.mean(axis=0)
    ensure(base > 0, "No fMRI outcome variance")
    return dict(validation=validation, selected=selected, held=held, gain=np.array([1-fixed/base, 1-chosen/base]))


def bootstrap(x, y, indices, repeats=10000):
    rng = np.random.default_rng(882)
    counts = np.zeros((4, len(PENALTIES)), dtype=int)
    scores = np.empty((repeats, 2))
    for i in range(repeats):
        resample = [rng.choice(a, size=len(a)) for a in indices]
        result = nested(x, y, resample)
        counts[list(SITES), result["selected"]] += 1
        scores[i] = result["gain"]
        if (i+1) % 100 == 0:
            print(i+1, "nested refits", file=sys.stderr, flush=True)
    quantiles = np.quantile(scores, [.025, .5, .975], axis=0)
    return dict(repeats=repeats, selectionCounts=counts.tolist(), fixed=quantiles[:, 0].tolist(),
                nested=quantiles[:, 1].tolist(), seed=882)


def analyze(root):
    groups, data, y, _ = fc.cohort(private(root), "desikan", "full")
    x = data["cohi"].reshape(len(y), -1)
    indices = [np.flatnonzero(groups == i) for i in SITES]
    result = nested(x, y, indices)
    baseline = fc.describe(fc.folds(groups, x, y))
    np.testing.assert_allclose(result["held"][:, 1], [d["mse"] for d in baseline["sites"]], atol=1e-11, rtol=0)
    return dict(schema="cerbro-nested-connectome-v1", protocol=PLAN, penalties=list(PENALTIES),
                selected=[PENALTIES[i] for i in result["selected"]], validation=result["validation"].tolist(),
                lossColumns=["mean", "fixed", "selected"], held=result["held"].tolist(),
                fixed=float(result["gain"][0]), nested=float(result["gain"][1]), bootstrap=bootstrap(x, y, indices),
                sha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                status="Exploratory after the primary analysis. Same 72 people across four centers.",
                attribution="Wirsich et al., Zenodo v1, doi:10.5281/zenodo.3905103. New analysis under CC BY 4.0.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    print(json.dumps(analyze(parser.parse_args().root), sort_keys=True, allow_nan=False, indent=2))
