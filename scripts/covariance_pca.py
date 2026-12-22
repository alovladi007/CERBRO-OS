"""Replay the fixed EEGMMIDB log-covariance PCA plan using private reductions."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np

import cross_task as ct
from history_balance import reference
from physionet_fetch import ensure, private

PLAN = "571d89675ee6346830d01ad7779005add9597f11"
SEED = 61224


def log_vectors(covs):
    ensure(covs.ndim == 3 and covs.shape[1:] == (10, 10) and np.isfinite(covs).all()
           and np.allclose(covs, covs.transpose(0, 2, 1), atol=1e-10, rtol=0)
           and np.allclose(np.trace(covs, axis1=1, axis2=2), 1, atol=1e-10, rtol=0),
           "Invalid normalized EEG covariance")
    values, basis = np.linalg.eigh(covs)
    ensure(values.min() >= -1e-10, "Covariance must be positive semidefinite")
    logged = (basis * np.log(.9*values+.01)[:, None, :]) @ basis.transpose(0, 2, 1)
    i, j = np.triu_indices(10)
    out = logged[:, i, j]*np.where(i == j, 1., np.sqrt(2))
    ensure(np.allclose((out**2).sum(axis=1), (logged**2).sum(axis=(1, 2))), "Geometry mismatch")
    return out


def project(train, held):
    """Fit only on training rows and check the selected subspace without sign conventions."""
    features, checks = [], []
    for band in range(3):
        x, z = (log_vectors(block[:, band]) for block in (train, held))
        center = x.mean(axis=0)
        x = x-center
        _, singular, vt = np.linalg.svd(x, full_matrices=False)
        ensure(singular[3] > singular[4]+1e-10, "Non-unique four-dimensional subspace")
        axes = vt[:4].T
        values, vec = np.linalg.eigh(x.T@x)
        alt = vec[:, -4:]
        gap = float(abs(axes@axes.T-alt@alt.T).max())
        retained = float(sum(singular[:4]**2)/sum(singular**2))
        ensure(gap < 1e-9 and abs(retained-values[-4:].sum()/values.sum()) < 1e-10,
               "PCA decompositions disagree")
        features.append(np.vstack([x, z-center])@axes)
        checks.append(dict(fraction=retained, projectorMaxError=gap))
    return np.column_stack(features), checks


def analyze(root):
    checks, ref = ct.release(root), reference()
    ensure(ct.version() == ref["reductionSha256"] and ct.source.PIN == ref["indexSha256"],
           "Source release or extraction changed")
    group, audit = ct.cohort(root, checks, ct.TASKS["unilateral"]["imagery"])
    arm = ref["tasks"]["unilateral"]
    ensure(all(arm["audits"]["imagery"][k] == v for k, v in audit.items()), "Input counts changed")
    ct.original(group)
    train, test = ct.split(group, set(group))
    y, truth = (ct.eeg.column(people, "label") for people in (train, test))
    draws = np.random.default_rng(SEED).integers(len(test), size=(ct.DRAWS, len(test)))
    cuts = np.cumsum(list(map(len, test)))[:-1]
    predictions, scores, models, variance = {}, {}, {}, {}
    def evaluate(key, predicted):
        matrices = np.stack([ct.eeg.mi.matrix(p, a) for p, a in zip(test, np.split(predicted, cuts))])
        scores[key] = ct.eeg.accuracy(matrices)
        predictions[key] = predicted
        models[key] = dict(**ct.estimate(scores[key], draws), confusion=matrices.sum(axis=0).tolist())
    for window, key in (("post", "spatial"), ("pre", "earlySpatial")):
        x, held = (ct.eeg.column(people, key) for people in (train, test))
        evaluate(window, ct.eeg.decode(x, y, held))
        target = arm["targets"]["imagery"]["routes"]["within"]["models"][window]
        ensure(models[window]["confusion"] == target["confusion"]
               and abs(models[window]["mean"]-target["mean"]) < 1e-12, "Source model changed")
    for window, key in (("post", "spatial"), ("pre", "earlySpatial")):
        x, held = (ct.eeg.column(people, key) for people in (train, test))
        z, variance[window] = project(x, held)
        ensure(z.shape == (len(y)+len(truth), 12), "Changed feature dimension")
        evaluate("pca_"+window, ct.eeg.decode(z[:len(y)], y, z[len(y):]))
    contrasts = {}
    for name, a, b in (("post", "post", "pca_post"), ("pre", "pre", "pca_pre"),
                       ("spatialTiming", "pre", "post"), ("pcaTiming", "pca_pre", "pca_post")):
        contrasts[name] = ct.compare(truth, predictions[a], predictions[b], scores[a], scores[b], draws)
    return dict(schema="cerbro-covariance-pca-v1", protocol=PLAN, seed=SEED, draws=ct.DRAWS,
                scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(), indexSha256=ct.source.PIN,
                reductionSha256=ct.version(), attribution=ref["attribution"], files=audit["files"],
                training=len(train), trainingTrials=len(y), held=len(test), trials=len(truth),
                models=models, variance=variance, contrasts=contrasts)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(analyze(private(parser.parse_args().cache)), allow_nan=False, indent=2))
