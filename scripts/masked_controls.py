"""Disjoint bipolar and within-person misalignment controls. Aggregate output only."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np

import masked_eeg as original
from physionet_fetch import ensure, private

PLAN = "a2105df2db4efcfca6c21c5ec1af427dc56e2699"
PLUS = [0, 5, 3, 8]   # C3, C4, C1, C2
MINUS = [1, 6, 4, 9]  # FC3, FC4, C5, C6


def channels(raw):
    delta = raw[PLUS] - raw[MINUS]
    bipolar = np.log(np.maximum(1e-6, delta.reshape(4, 4, 80).std(axis=2)))
    return np.vstack((original.tokens(raw), bipolar))


def rotation(ids):
    order = np.arange(len(ids))
    for i in np.unique(ids):
        idx = np.flatnonzero(ids == i)
        order[idx] = np.roll(idx, len(idx)//2)
    ensure(np.all(order != np.arange(len(ids))) and np.array_equal(ids[order], ids) and
           np.array_equal(np.sort(order), np.arange(len(ids))), "Invalid trial rotation")
    return order


def score(x, ids, targets):
    ensure(x.shape == (len(ids), x.shape[1], 4) and np.isfinite(x).all() and
           len(np.unique(ids)) == 60 and np.array_equal(np.unique(ids), np.arange(60)),
           "Invalid controls")
    shift = rotation(ids)
    errors = np.empty((len(ids), 8, 3))
    for f in range(5):
        train = ids%5 != f
        for j in range(8):
            s, t = targets[j//4], j % 4
            y = x[:, s, t]
            # Independently fit augmented least squares using only unshifted training rows.
            v = np.column_stack([x[:, i, t] for i in range(x.shape[1]) if i != s])
            a = v[train]
            scale = np.linalg.norm(a-a.mean(axis=0), axis=0)/np.sqrt(len(a))
            z = (v-a.mean(axis=0))/np.where(scale < 1e-12, 1, scale)
            design = np.column_stack([np.ones(len(x)), z])
            fit = np.vstack((design[train], np.sqrt(.01*len(a))*np.eye(design.shape[1])[1:]))
            w = np.linalg.lstsq(fit, np.r_[y[train], np.zeros(a.shape[1])], rcond=None)[0]
            errors[~train, j, 0] = (y[~train]-y[train].mean())**2
            features = np.delete(x[:, :, t], s, axis=1)
            for k, order in enumerate((np.arange(len(x)), shift), 1):
                control = features.copy()
                control[~train] = features[order[~train]]
                p = original.predict(control, y, train)
                q = design[order[~train]]@w
                ensure(np.allclose(p, q, rtol=0, atol=1e-9), "Control solver mismatch")
                errors[~train, j, k] = (p-y[~train])**2
    loss = np.array([errors[ids == i].mean(axis=(0, 1)) for i in range(60)]).mean(axis=0)
    ensure(np.isfinite(loss).all() and loss[0] > 0, "Invalid mean losses")
    return {name: dict(mse=float(mse), reduction=float(1-mse/loss[0]))
            for name, mse in zip(("mean", "aligned", "rotated"), loss)}


def run(root, training):
    pinned = original.cache.load(training, mapped=True)
    x = original.extract(private(root), pinned, transform=channels, rows=14)
    evidence = Path(__file__).resolve().parents[1]/"web/lib/masked-eeg-evidence.mjs"
    first = json.loads(evidence.read_text().split("export const evidence = ")[1].strip().rstrip(";"))
    ensure(first["training"] == original.cache.PIN and first["plan"] == original.PLAN, "Prior study changed")
    windows = {}
    for window, block in x.items():
        result = {}
        for name, data, targets in (("original", block[:, :10], (0, 5)),
                                    ("single", block[:, PLUS], (0, 1)),
                                    ("bipolar", block[:, 10:], (0, 1))):
            result[name] = score(data, pinned["ids"], targets)
        for name, old in (("mean", "mean"), ("aligned", "sensors")):
            for key in ("mse", "reduction"):
                ensure(abs(result["original"][name][key]-first["windows"][window][old][key]) < 1e-10,
                       "Prior estimates changed")
        windows[window] = result
    return dict(plan=PLAN, training=original.cache.PIN, windows=windows)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("training", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.source, args.training), allow_nan=False))
    except Exception:
        sys.exit("Masked EEG control replay failed. Verify the source and original analysis.")
