"""Epoch-level restart path for the fixed CPU EEG encoder. No executable archives."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile

import numpy as np
import torch
from torch import nn

import eeg_encoder as enc
from physionet_fetch import ensure, private


def checksum(arrays):
    digest = hashlib.sha256()
    for key, a in sorted(arrays.items()):
        ensure(a.dtype.kind in "iufU" and (a.dtype.kind == "U" or np.isfinite(a).all()), "Invalid checkpoint value")
        digest.update(f"{key}|{a.shape}|{a.dtype.str}|".encode())
        digest.update(a.tobytes())
    return digest.hexdigest()


def save(path, tag, epoch, best, chosen, state, model, optimizer):
    arrays = {"tag": np.array(tag), "epoch": np.array(epoch), "best": np.array(best),
              "chosen": np.array(chosen), "rng": torch.get_rng_state().numpy()}
    arrays.update({"best."+k: v for k, v in state.items()})
    arrays.update({"now."+k: v.detach().numpy() for k, v in model.state_dict().items()})
    for i, item in optimizer.state_dict()["state"].items():
        for k, v in item.items():
            arrays[f"opt.{i}.{k}"] = v.detach().numpy()
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        np.savez(tmp, **arrays, checksum=checksum(arrays))
    try:
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


def restore(path, tag, model, optimizer):
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 1000000, "Invalid partial fit")
    with np.load(path, allow_pickle=False) as z:
        arrays = dict(z)
    expected = str(arrays.pop("checksum"))
    ensure(checksum(arrays) == expected and str(arrays["tag"]) == tag, "Partial fit drift")
    epoch, best, chosen = int(arrays["epoch"]), float(arrays["best"]), int(arrays["chosen"])
    ensure(1 <= chosen <= epoch <= 40, "Invalid epoch")
    state = {k: arrays["best."+k] for k in model.state_dict()}
    model.load_state_dict({k: torch.from_numpy(arrays["now."+k]) for k in model.state_dict()}, strict=True)
    saved = optimizer.state_dict()
    for p in saved["param_groups"][0]["params"]:
        saved["state"][p] = {k: torch.from_numpy(arrays[f"opt.{p}.{k}"]) for k in ("step", "exp_avg", "exp_avg_sq")}
    optimizer.load_state_dict(saved)
    torch.set_rng_state(torch.from_numpy(arrays["rng"]))
    return epoch, best, chosen, state


def fit(x, y, ids, seed, window, partial, epochs=40, writer=save):
    """Mirror the frozen optimizer and restore RNG state after constructing the fresh modules."""
    ensure(window in enc.WINDOWS and seed in enc.SEEDS and 1 <= epochs <= 40, "Unknown fit")
    tag = json.dumps(dict(identity=enc.identity(), seed=seed, window=window, epochs=epochs,
                          resume=hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                          data=checksum({"x": x.numpy(), "y": y.numpy(), "ids": ids.numpy()})), sort_keys=True)
    torch.manual_seed(seed)
    train, valid, weights = enc.split(ids, (seed-6100)//10)
    model = enc.network()
    optimizer = torch.optim.AdamW(model.parameters(), lr=.001, weight_decay=.01)
    loss = nn.BCEWithLogitsLoss()
    val_loss = nn.BCEWithLogitsLoss(reduction="none")
    last, best, chosen, state = 0, float("inf"), 0, None
    held = x[valid]
    if partial.exists():
        last, best, chosen, state = restore(partial, tag, model, optimizer)
        ensure(last <= epochs, "Unexpected training duration")
    for epoch in range(last+1, epochs+1):
        model.train()
        for idx in train[torch.randperm(len(train))].split(64):
            optimizer.zero_grad(set_to_none=True)
            objective = loss(model(x[idx]).flatten(), y[idx])
            objective.backward()
            optimizer.step()
        model.eval()
        with torch.inference_mode():
            logits = torch.cat([model(batch).flatten().double() for batch in held.split(128)])
            score = (weights * val_loss(logits, y[valid].double())).sum().item()
        ensure(np.isfinite(score), "Invalid validation loss")
        if score < best:
            best, chosen = score, epoch
            state = {k: v.detach().numpy().copy() for k, v in model.state_dict().items()}
        writer(partial, tag, epoch, best, chosen, state, model, optimizer)
    return state, chosen, best


def train(x, y, ids, output):
    output = private(output)
    config = enc.identity()
    for seed in enc.SEEDS:
        for window in enc.WINDOWS:
            path = enc.checkpoint(output, window, seed)
            partial = path.with_suffix(".epoch.npz")
            if not path.exists():
                state, epoch, score = fit(x[window], y, ids, seed, window, partial)
                meta = dict(seed=seed, window=window, identity=config, epoch=epoch,
                            validation=score, digest=enc.digest_state(state))
                enc.write(path, state, meta)
            enc.restore(path)
            partial.unlink(missing_ok=True)
            print(seed, window, "verified", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("physionet", type=Path)
    parser.add_argument("checkpoints", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    enc.setup()
    args.checkpoints.mkdir(mode=0o700, exist_ok=True)
    train(*enc.tensors(enc.phys(args.physionet, True)), args.checkpoints)
