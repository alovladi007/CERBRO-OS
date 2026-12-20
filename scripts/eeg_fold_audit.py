"""Describe the pinned inner folds and completed starts without opening test data."""
import argparse
import json
from pathlib import Path

import numpy as np

import eeg_fit_audit as fits
import eeg_training_cache as cache
from physionet_fetch import ensure, private


def distribution(groups, labels):
    ensure(groups.ndim == 1 and groups.shape == labels.shape and groups.dtype.kind in "iu"
           and np.array_equal(np.unique(groups), np.arange(60)) and (groups[1:] >= groups[:-1]).all()
           and np.isin(labels, (0, 1)).all(), "Invalid participant grouping or target")
    counts = np.bincount(groups, minlength=60)
    rights = np.bincount(groups, weights=labels, minlength=60)
    ensure(((rights > 0) & (rights < counts)).all(), "Each training participant needs both classes")
    rows = []
    for fold in range(5):
        valid = groups % 5 == fold
        train = ~valid
        sizes = counts[groups[valid]]
        weights = 1. / (12 * sizes)
        mass = np.bincount(groups[valid], weights, minlength=60)
        ensure(np.allclose(mass, (np.arange(60) % 5 == fold) / 12, atol=1e-14, rtol=0),
               "Unequal participant weighting")
        rows.append(dict(fold=fold+1, trainingTrials=int(train.sum()),
                         validationLeft=int((labels[valid] == 0).sum()),
                         validationRight=int((labels[valid] == 1).sum()),
                         batchesPerEpoch=(int(train.sum())+63)//64))
    return rows


def audit(training_cache, root):
    root = private(root)
    arrays = cache.load(training_cache, mapped=True)
    rows = distribution(arrays["ids"], arrays["y"])
    ensure(all(row["batchesPerEpoch"] == 34 for row in rows), "Training fold sizes changed")
    report = fits.audit(root)
    reference = fits.identity()
    for i, row in enumerate(rows):
        windows = {}
        for window in fits.WINDOWS:
            completed = set()
            for seed in range(6100+i*10, 6110+i*10):
                path = root/f"{window}-{seed}.npz"
                if not path.exists():
                    continue
                _, epoch, _ = fits.check(path, window, seed, reference)
                with np.load(path, allow_pickle=False) as a:
                    ensure(all(int(a[f"{k}.num_batches_tracked"]) == row["batchesPerEpoch"] * epoch
                               for k in (1, 3, 9)), "Training fold and epoch disagree")
                completed.add(seed)
            windows[window] = completed
        row.update(pre=len(windows["pre"]), post=len(windows["post"]),
                   pairs=len(windows["pre"] & windows["post"]))
    ensure([r["pairs"] for r in rows] == report["pairedByFold"] and
           all(sum(r[k] for r in rows) == report["verified"][k] for k in fits.WINDOWS),
           "Fit inventory changed during check")
    return dict(schema="cerbro-encoder-folds-v1", trainingSha256=cache.PIN,
                protocol=fits.PROTOCOL, rows=rows, complete=report["complete"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training_cache", type=Path)
    parser.add_argument("checkpoints", type=Path)
    args = parser.parse_args()
    result = audit(args.training_cache, args.checkpoints)
    print(json.dumps(result, allow_nan=False, sort_keys=True, indent=2))
    raise SystemExit(0 if result["complete"] else 1)
