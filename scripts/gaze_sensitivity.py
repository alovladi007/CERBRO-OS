"""Two-day calibration sensitivity to the linear projection of EEG on EOG."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
import scipy
from scipy.io import loadmat
from sklearn.linear_model import Ridge
from sklearn.preprocessing import StandardScaler

import eeg_transfer as eeg
from physionet_fetch import private, ensure

PROTOCOL = "a7a825e7d2d834ae6ae4c65bc6662c38b7a29d76"
KEYS = ("original", "eye", "residual", "shared", "combined")


def read(root, name):
    blocks = loadmat(eeg.graz_fetch.verified(root, name), simplify_cells=True)["data"]
    rows = []
    for block in blocks[-6:]:
        for row in eeg.graz_run(block, Counter()):
            j = row["sequence"][1]-1
            start = int(block["trial"][j])-1
            ensure(block["y"][j] == (1 if row["label"] == -1 else 2), "Misaligned cue")
            for k, onset in (("pre", start), ("post", start+750)):
                row[k+"Signals"] = block["X"][onset:onset+500, eeg.PICKS + [22, 23, 24]].copy()
            rows.append(row)
    return rows


def design(samples):
    ensure(samples.ndim == 3 and samples.shape[1:] == (500, 13) and np.isfinite(samples).all(),
           "Invalid data")
    x = samples-samples.mean(axis=1, keepdims=True)
    t = np.arange(500)/250-.998
    eye = samples[:, :, 10:]
    summaries = np.concatenate([eye.mean(axis=1), eye.std(axis=1), (t @ eye)/(t @ t)], axis=1)
    return x[:, :, :10], x[:, :, 10:], summaries


def projection(brain, eye):
    a, b = eye.reshape(-1, 3), brain.reshape(-1, 10)
    w, _, rank, _ = np.linalg.lstsq(a, b, rcond=None)
    ensure(rank == 3, "Rank deficient EOG")
    np.testing.assert_allclose(w, np.linalg.solve(a.T @ a, a.T @ b), rtol=1e-7, atol=1e-9)
    residual = b-a @ w
    np.testing.assert_allclose((a.T @ residual)/(np.linalg.norm(a)*np.linalg.norm(b)), 0, atol=1e-10)
    return w


def arm(data, weights):
    brain, eye, summary = data
    shared = eye @ weights
    residual = brain-shared
    loss = 1-(residual**2).sum()/(brain**2).sum()
    def covariance(x):
        return np.stack([eeg.features(trial.T)[1] for trial in x])
    return dict(eye=summary, original=covariance(brain), residual=covariance(residual),
                shared=covariance(shared)), loss


def predictions(train, test, y):
    """Use one training set for every basis, centering, scale and linear fit."""
    left, right = {}, {}
    for key in ("original", "residual", "shared"):
        basis = eeg.filters(train[key], y)
        left[key] = eeg.project(train[key], basis)
        right[key] = eeg.project(test[key], basis)
    for x, data in ((left, train), (right, test)):
        x["eye"] = data["eye"]
        x["combined"] = np.c_[x["eye"], x["residual"]]
    out = {}
    for key in KEYS:
        out[key] = eeg.decode(left[key], y, right[key])
        scale = StandardScaler().fit(left[key])
        model = Ridge(alpha=10, solver="svd").fit(scale.transform(left[key]), y)
        score = model.predict(scale.transform(right[key]))
        np.testing.assert_array_equal(out[key], np.where(score >= 0, 1, -1))
    return out


def evaluate(training, testing, window):
    def columns(person):
        return design(eeg.column([person], window+"Signals"))
    a, b = columns(training), columns(testing)
    weights = projection(*a[:2])
    train, _ = arm(a, weights)
    test, fraction = arm(b, weights)
    for data, rows in ((train, training), (test, testing)):
        target = "earlySpatial" if window == "pre" else "spatial"
        np.testing.assert_allclose(data["original"], eeg.column([rows], target), atol=1e-12)
        if window == "post":
            np.testing.assert_allclose(data["eye"], eeg.column([rows], "eye"), atol=1e-11)
    out = predictions(train, test, eeg.column([training], "label"))
    return {k: eeg.mi.matrix(testing, q) for k, q in out.items()}, fraction


def summarize(matrices, removed):
    draws = np.random.default_rng(742).integers(9, size=(10000, 9))
    scores = {k: eeg.accuracy(v) for k, v in matrices.items()}
    def contrast(a, b):
        x = scores[a]-scores[b]
        return dict(change=float(x.mean()), bootstrap95=eeg.mi.interval(x, draws))
    differences = {}
    for key in ("post", "pre"):
        for a, b in (("residual", "original"), ("residual", "shared"), ("combined", "eye")):
            first, second = key+"_"+a, key+"_"+b
            differences[first+"-"+second] = contrast(first, second)
    differences["post_residual-pre_residual"] = contrast("post_residual", "pre_residual")
    models = {k: dict(balancedAccuracy=float(x.mean()), bootstrap95=eeg.mi.interval(x, draws),
                      above=int(sum(x > .5+1e-12)), tied=int(sum(abs(x-.5) <= 1e-12)),
                      below=int(sum(x < .5-1e-12)), confusion=matrices[k].sum(axis=0).tolist())
              for k, x in scores.items()}
    return dict(participants=9, trials=int(matrices["post_original"].sum()), models=models,
                differences=differences, fractionRemoved={k: float(np.mean(v)) for k, v in removed.items()})


def analyze(root, reference):
    root = private(root)
    results = {w+"_"+k: [] for w in ("pre", "post") for k in KEYS}
    removed = {"pre": [], "post": []}
    for i in range(1, 10):
        train, held = [read(root, f"A0{i}{d}.mat") for d in "TE"]
        for rows in (train, held):
            ensure(all(sum(r["label"] == y for r in rows) >= 20 for y in (-1, 1)), "Missing trials")
        for w in removed:
            matrices, value = evaluate(train, held, w)
            removed[w].append(value)
            for key, c in matrices.items():
                results[w+"_"+key].append(c)
    group = summarize({k: np.stack(v) for k, v in results.items()}, removed)
    for key, old in (("post_original", "spatial"), ("pre_original", "earlySpatial"), ("post_eye", "eye")):
        ensure(group["models"][key] == reference["calibrated"]["models"][old], "Original calibration changed")
    return dict(schema="cerbro-graz-eye-control-v1", protocol=PROTOCOL, files=18, **group,
                sha256={p.name: sha256(p.read_bytes()).hexdigest() for p in (
                    Path(__file__), Path(eeg.__file__), Path(eeg.mi.__file__), eeg.graz_fetch.LOCK)},
                attribution="Brunner, Leeb, Müller-Putz, Schlögl and Pfurtscheller, Graz University of Technology, BNCI 001-2014.",
                license="CC BY-ND 4.0", licenseUrl="https://creativecommons.org/licenses/by-nd/4.0/",
                versions=dict(numpy=np.__version__, scipy=scipy.__version__),
                limitations="Exploratory on nine people. Linear projection can miss eye activity and remove brain activity. "
                            "No inference about movement intent or source localization.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("reference", type=Path)
    args = parser.parse_args()
    print(json.dumps(analyze(args.root, json.loads(args.reference.read_bytes())),
                     sort_keys=True, indent=2, allow_nan=False))
