"""Development-only, aggregate EEG patch reconstruction on verified imagery inputs."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import sys

import numpy as np

import eeg_training_cache as cache
from packed_imagery import recording
import physionet_fetch as source
from physionet_fetch import ensure, private

PLAN = "b35dfe6997cdce534aae0ae5e2ef147e9315bce5"
METHODS = ("mean", "sensors", "times", "both")
WINDOWS = ("pre", "post")


def tokens(x):
    ensure(x.shape == (10, 320) and np.isfinite(x).all(), "Invalid ten-sensor window")
    blocks = x.astype(float).reshape(10, 4, 80)
    return np.log(np.maximum(1e-6, blocks.std(axis=-1)))


def extract(root, pinned, *, transform=tokens, rows=10):
    """Reproduce the accepted rows and verify the training tensor at every position."""
    import eeg_transfer as reader
    from eeg_transfer import baseline, mi
    ensure(mi.CHANNELS[0] == "C3" and mi.CHANNELS[5] == "C4", "Channel order drift")
    checks = source.inventory(source.verified(root/source.INDEX, source.PIN), imagery=True)
    windows = {w: np.empty((2692, rows, 4)) for w in WINDOWS}
    people = n = 0
    for subject in sorted(baseline.TRAIN, key=baseline.rank):
        group = []
        for run in mi.RUNS:
            name = f"{subject}R{run:02}.edf"
            raw = recording(root/name, checks[name])
            parsed = mi.read(raw)
            if parsed is None:
                continue
            signal, events = parsed
            x = reader.electrodes(raw)
            ensure(np.array_equal(signal, reader.local(x)), "Montage mismatch")
            onsets = [at for at, _, code in events if code != "T0"]
            for row in mi.trials(signal, events, run, Counter()):
                t = onsets[row["sequence"][1] - 1]
                group.append(dict(run=run, label=row["label"], pre=x[:, t-360:t-40].copy(),
                                  post=x[:, t+120:t+440].copy()))
        if not mi.eligible(group):
            continue
        for row in group:
            ensure(n < 2692 and pinned["ids"][n] == people and
                   pinned["y"][n] == (row["label"] == 1), "Row alignment drift")
            for w in WINDOWS:
                ensure(np.array_equal(cache.normalize(row[w]), pinned[w][n, 0]),
                       "Training data mismatch")
                windows[w][n] = transform(row[w])
            n += 1
        people += 1
    ensure((people, n) == (60, 2692), "Incomplete training cohort")
    return windows


def context(x, channel, position, method):
    ensure(method in METHODS and 0 <= channel < 10 and 0 <= position < 4, "Invalid mask")
    blocks = [np.empty((len(x), 0))]
    if method in ("sensors", "both"):
        blocks.append(np.delete(x[:, :, position], channel, axis=1))
    if method in ("times", "both"):
        blocks.append(np.delete(x[:, channel, :], position, axis=1))
    return np.column_stack(blocks)


def predict(x, y, train):
    center = x[train].mean(axis=0)
    scale = x[train].std(axis=0)
    z = (x-center)/np.where(scale < 1e-12, 1., scale)
    offset = y[train].mean()
    a = z[train]
    slopes = np.linalg.solve(a.T@a + 0.01*len(a)*np.eye(x.shape[1]), a.T@(y[train]-offset))
    return offset + z[~train]@slopes


def independent(x, channel, position, method, train):
    """Rebuild the design by enumerating visible cells. Fit augmented least squares."""
    columns = []
    for s in range(10):
        for t in range(4):
            if (t == position and s != channel and method in ("sensors", "both")) or (
                    s == channel and t != position and method in ("times", "both")):
                v = x[:, s, t]
                u = v[train]
                sigma = np.linalg.norm(u-u.mean())/np.sqrt(len(u))
                columns.append((v-u.mean())/(1 if sigma < 1e-12 else sigma))
    design = np.column_stack([np.ones(len(x)), *columns])
    penalty = np.eye(len(columns)+1)[1:] * np.sqrt(.01*np.sum(train))
    response = np.r_[x[train, channel, position], np.zeros(len(columns))]
    slopes = np.linalg.lstsq(np.vstack([design[train], penalty]), response, rcond=None)[0]
    return design[~train]@slopes


def evaluate(x, ids):
    ensure(x.shape == (len(ids), 10, 4) and np.isfinite(x).all() and
           ids.ndim == 1 and ids.dtype.kind in "iu" and len(ids) > 0 and
           len(np.unique(ids)) >= 5 and np.array_equal(np.unique(ids), np.arange(len(np.unique(ids)))),
           "Invalid folds or tokens")
    folds = ids % 5
    errors = np.empty((len(ids), 8, len(METHODS)))
    check = np.empty_like(errors)
    for fold in range(5):
        train = folds != fold
        for j in range(8):
            s, t = (0, 5)[j//4], j % 4
            y = x[:, s, t]
            for k, method in enumerate(METHODS):
                p = predict(context(x, s, t, method), y, train)
                q = independent(x, s, t, method, train)
                ensure(np.allclose(p, q, rtol=0, atol=1e-9), "Solver mismatch")
                errors[~train, j, k] = (p-y[~train])**2
                check[~train, j, k] = (q-y[~train])**2
    person = np.array([np.bincount(ids, weights=e)/np.bincount(ids)
                       for e in errors.mean(axis=1).T]).T
    loss = np.array([person[f::5].mean(axis=0) for f in range(5)])
    means = person.mean(axis=0)
    reference = np.array([check[ids == i].mean(axis=(0, 1)) for i in np.unique(ids)])
    ensure(np.allclose(person, reference, rtol=0, atol=1e-10) and np.all(loss[:, 0] > 0),
           "Cannot reproduce person losses or zero baseline")
    result = {}
    for k, method in enumerate(METHODS):
        gains = 1-loss[:, k]/loss[:, 0]
        result[method] = dict(mse=float(means[k]), reduction=float(1-means[k]/means[0]),
                              foldRange=[float(gains.min()), float(gains.max())])
    return result


def run(root, training):
    arrays = cache.load(training, mapped=True)
    x = extract(private(root), arrays)
    return dict(plan=PLAN, training=cache.PIN, people=60, trials=2692, folds=5,
                targetsPerTrial=8, windows={w: evaluate(x[w], arrays["ids"]) for w in WINDOWS})


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("training", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.source, args.training), allow_nan=False))
    except Exception:
        sys.exit("Masked EEG replay failed. Check the release, training cache and environment.")
