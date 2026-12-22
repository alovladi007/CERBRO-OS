"""Independent float64 forward pass of the fixed CPU encoder on training folds only."""
import argparse
import json
from pathlib import Path

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

import eeg_fit_audit as fits
import eeg_training_cache as cache
from physionet_fetch import ensure, private

# Float32 convolutions and batch normalization in the original CPU trainer.
TOLERANCE = 1e-6


def logits(x, state):
    """Evaluate with explicit grouped cross-correlations, frozen statistics and no dropout."""
    def normalize(z, layer):
        def param(k):
            return state[f"{layer}.{k}"][None, :, None, None]
        return ((z - param("running_mean")) / np.sqrt(param("running_var") + 1e-5)
                * param("weight") + param("bias"))

    def activate_pool(z, width):
        negative = z < 0
        z[negative] = np.expm1(z[negative])
        return z.reshape(*z.shape[:-1], -1, width).mean(axis=-1)

    # Cross-correlate each channel separately with the same eight temporal filters.
    frames = sliding_window_view(x[:, 0].astype(float), 41, axis=-1)
    temporal = frames.reshape(-1, 41).copy() @ state["0.weight"][:, 0, 0].T
    z = normalize(temporal.reshape(len(x), 10, 280, 8).transpose(0, 3, 1, 2), 1)
    spatial = state["2.weight"].reshape(8, 2, 10)
    z = np.einsum("bfct,fsc->bfst", z, spatial).reshape(len(x), 16, 1, 280)
    z = activate_pool(normalize(z, 3), 4)
    padded = np.pad(z[:, :, 0], ((0, 0), (0, 0), (7, 7)))
    depth = np.einsum("bftk,fk->bft", sliding_window_view(padded, 15, axis=-1),
                      state["7.weight"][:, 0, 0])
    z = (state["8.weight"][:, :, 0, 0] @ depth)[:, :, None, :]
    z = activate_pool(normalize(z, 9), 5)
    return z.reshape(len(x), 224) @ state["14.weight"][0] + state["14.bias"][0]


def evaluate(root, training_cache, *, mapped=False):
    root = private(root)
    report = fits.audit(root)
    arrays = cache.load(training_cache, mapped=mapped)
    worst = None
    for window in fits.WINDOWS:
        count = 0
        for seed in range(6100, 6150):
            path = root / f"{window}-{seed}.npz"
            if not path.exists():
                continue
            with np.load(path, allow_pickle=False) as archive:
                state = {k: archive[k].astype(float) for k in fits.TENSORS}
                meta = json.loads(str(archive["metadata"]))
            valid = np.flatnonzero(arrays["ids"] % 5 == (seed-6100)//10)
            batches = (len(arrays["ids"]) - len(valid) + 63) // 64
            ensure(all(state[f"{k}.num_batches_tracked"] == batches*meta["epoch"] for k in (1,3,9)),
                   "Batch count mismatch")
            values = np.concatenate([logits(arrays[window][valid[i:i+16]], state)
                                     for i in range(0, len(valid), 16)])
            loss = np.logaddexp(0., (1 - 2*arrays["y"][valid])*values)
            groups = arrays["ids"][valid]
            estimates = [loss[groups == g].mean() for g in np.unique(groups)]
            error = abs(float(np.mean(estimates)) - meta["validation"])
            ensure(len(estimates) == 12 and error <= TOLERANCE, "Validation mismatch")
            worst = max(error, worst or 0.)
            count += 1
        ensure(count == report["verified"][window], "Fit inventory changed, rerun")
    report.update(schema="cerbro-numpy-replay-v1", trainingSha256=cache.PIN,
                  maxAbsoluteError=worst, tolerance=TOLERANCE)
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoints", type=Path)
    parser.add_argument("training_cache", type=Path)
    parser.add_argument("--mapped", action="store_true",
                        help="Use private memory maps for the uncompressed training cache")
    args = parser.parse_args()
    result = evaluate(args.checkpoints, args.training_cache, mapped=args.mapped)
    print(json.dumps(result, allow_nan=False, sort_keys=True, indent=2))
    raise SystemExit(0 if result["complete"] else 1)
