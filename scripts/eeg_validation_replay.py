"""Replay selected EEG weights on inner validation people only. Emit aggregate counts."""
import argparse
import json
from pathlib import Path

import numpy as np

import eeg_encoder as enc
import eeg_fit_audit as fits
import eeg_training_cache as cache
from physionet_fetch import ensure, private

TOLERANCE = 1e-12


def person_loss(logits, labels, groups):
    """Equal weight per person, even when the number of retained trials varies."""
    ensure(logits.ndim == 1 and logits.shape == labels.shape == groups.shape and
           len(groups) and np.isfinite(logits).all() and np.isin(labels, [0, 1]).all(),
           "Invalid validation vectors")
    losses = np.logaddexp(0., np.where(labels == 1, -logits.astype(float), logits))
    return float(np.mean([losses[groups == g].mean() for g in np.unique(groups)]))


def replay_one(net, meta, arrays):
    fold = (meta["seed"] - 6100) // 10
    groups = arrays["ids"]
    valid = groups % 5 == fold
    ensure(len(np.unique(groups[valid])) == 12 and len(np.unique(groups[~valid])) == 48,
           "Unexpected inner split")
    batches = (int((~valid).sum()) + 63) // 64
    counters = [v.item() for k, v in net.state_dict().items() if k.endswith("num_batches_tracked")]
    ensure(counters == [meta["epoch"] * batches] * 3, "Epoch and batch counts disagree")
    x = enc.torch.from_numpy(arrays[meta["window"]][valid])
    net.eval()
    with enc.torch.inference_mode():
        logits = np.concatenate([net(chunk).flatten().numpy() for chunk in x.split(128)])
    score = person_loss(logits, arrays["y"][valid], groups[valid])
    error = abs(score - meta["validation"])
    ensure(error <= TOLERANCE, "Inner validation loss mismatch")
    return error


def replay(root, training_cache, *, require_complete=True, mapped=False):
    """Return only the exact models replayed. Never read an evaluation input here."""
    root = private(root)
    report = fits.audit(root)
    ensure(report["complete"] or not require_complete, "All 100 fits required before scoring")
    arrays = cache.load(training_cache, mapped=mapped)
    models = {k: [] for k in enc.WINDOWS}
    seen = set()
    worst = 0.
    for window in enc.WINDOWS:
        for seed in enc.SEEDS:
            path = enc.checkpoint(root, window, seed)
            if not require_complete and not path.exists():
                continue
            net, meta = enc.restore(path)
            ensure(meta["digest"] not in seen, "Repeated model during replay")
            seen.add(meta["digest"])
            worst = max(worst, replay_one(net, meta, arrays))
            models[window].append((net, meta))
        ensure(len(models[window]) == report["verified"][window], "Fit inventory changed, rerun")
    report.update(schema="cerbro-validation-replay-v1", trainingSha256=cache.PIN,
                  maxAbsoluteError=worst if seen else None, tolerance=TOLERANCE)
    return models, report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkpoints", type=Path)
    parser.add_argument("training_cache", type=Path)
    parser.add_argument("--mapped", action="store_true",
                        help="Use private memory maps for the uncompressed training cache")
    args = parser.parse_args()
    enc.setup()
    _, result = replay(args.checkpoints, args.training_cache, require_complete=False, mapped=args.mapped)
    print(json.dumps(result, allow_nan=False, sort_keys=True, indent=2))
    raise SystemExit(0 if result["complete"] else 1)
