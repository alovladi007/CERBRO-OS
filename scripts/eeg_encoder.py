"""Participant-separated temporal EEG encoder. All fitting uses PhysioNet training people only."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import tempfile
import time
from collections import Counter

import numpy as np
from scipy.signal import resample_poly
import torch
from torch import nn

import eeg_transfer as transfer
from eeg_transfer import baseline, mi, source, ensure, private

PROTOCOL = "58a79213e8192b7b19ccac95bfa0114fdd422f4c"
WINDOWS = ("pre", "post")
SEEDS = range(6100, 6150)


def network():
    return nn.Sequential(
        nn.Conv2d(1, 8, (1, 41), bias=False),
        nn.BatchNorm2d(8),
        nn.Conv2d(8, 16, (10, 1), groups=8, bias=False),
        nn.BatchNorm2d(16), nn.ELU(), nn.AvgPool2d((1, 4)), nn.Dropout(.25),
        nn.Conv2d(16, 16, (1, 15), padding=(0, 7), groups=16, bias=False),
        nn.Conv2d(16, 16, 1, bias=False),
        nn.BatchNorm2d(16), nn.ELU(), nn.AvgPool2d((1, 5)), nn.Dropout(.25),
        nn.Flatten(), nn.Linear(16 * 14, 1))


def preprocess(window):
    ensure(window.shape in ((10, 320), (10, 500), (10, 1024))
           and np.isfinite(window).all(), "Unexpected EEG dimensions")
    x = resample_poly(window.astype(float), 320, window.shape[1], axis=1)
    x -= x.mean(axis=0)
    x -= x.mean(axis=1, keepdims=True)
    rms = np.sqrt(np.mean(x**2))
    ensure(rms > 1e-10 and np.isfinite(rms), "Degenerate EEG window")
    return np.clip(x/rms, -8, 8).astype(np.float32)


def phys(root, training):
    root = private(root)
    checks = source.inventory(source.verified(root / source.INDEX, source.PIN), imagery=True)
    people = []
    for subject in sorted(baseline.SUBJECTS, key=baseline.rank):
        if (subject in baseline.TRAIN) != training:
            continue
        rows = []
        for run in mi.RUNS:
            name = f"{subject}R{run:02}.edf"
            raw = source.verified(root / name, checks[name])
            parsed = mi.read(raw)
            if parsed is None:
                continue
            signals, events = parsed
            x = transfer.electrodes(raw)
            ensure(np.array_equal(transfer.local(x), signals), "Montage mismatch")
            triggers = [at for at, _, code in events if code != "T0"]
            for row in mi.trials(signals, events, run, Counter()):
                at = triggers[row["sequence"][1]-1]
                row["before"] = preprocess(x[:, at-360:at-40])
                row["after"] = preprocess(x[:, at+120:at+440])
                _, row["spatial"] = transfer.features(x[:, at+120:at+440])
                rows.append(row)
        if mi.eligible(rows):
            people.append(rows)
    ensure((len(people), sum(map(len, people))) == ((60, 2692) if training else (43, 1918)),
           "Source sample changed")
    return people


def tensors(people):
    x = {k: torch.from_numpy(transfer.column(people, feature).astype(np.float32)[:, None])
         for k, feature in zip(WINDOWS, ("before", "after"))}
    y = torch.tensor(transfer.column(people, "label") == 1, dtype=torch.float32)
    ids = torch.repeat_interleave(torch.arange(len(people)), torch.tensor(list(map(len, people))))
    return x, y, ids


def split(ids, fold):
    ensure(0 <= fold < 5, "Unexpected fold")
    train = torch.where(ids % 5 != fold)[0]
    valid = torch.where(ids % 5 == fold)[0]
    ensure(len(train) and len(valid), "Empty fold")
    weights = 1 / torch.bincount(ids[valid])[ids[valid]].double()
    return train, valid, weights/weights.sum()


def probabilities(model, x):
    model.eval()
    with torch.inference_mode():
        return torch.cat([model(batch).flatten().double().sigmoid() for batch in x.split(128)])


def fit(x, y, ids, seed, epochs=40):
    torch.manual_seed(seed)
    train, valid, weights = split(ids, (seed-6100)//10)
    model = network()
    optimizer = torch.optim.AdamW(model.parameters(), lr=.001, weight_decay=.01)
    loss = nn.BCEWithLogitsLoss()
    val_loss = nn.BCEWithLogitsLoss(reduction="none")
    best = float("inf")
    held = x[valid]
    for epoch in range(1, epochs+1):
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
    return state, chosen, best


def identity():
    return dict(protocol=PROTOCOL, torch=str(torch.__version__), threads=torch.get_num_threads(),
                source=source.PIN, hashes={p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in map(Path, [__file__, transfer.__file__, mi.__file__, baseline.__file__, source.__file__])})


def checkpoint(root, window, seed):
    ensure(window in WINDOWS and seed in SEEDS, "Unknown fit")
    return root / f"{window}-{seed}.npz"


def restore(path):
    ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 1000000, "Invalid checkpoint")
    with np.load(path, allow_pickle=False) as archive:
        meta = json.loads(str(archive["metadata"]))
        ensure(meta["identity"] == identity() and path.name == f"{meta['window']}-{meta['seed']}.npz",
               "Checkpoint configuration changed")
        state = {k: torch.from_numpy(archive[k]) for k in archive if k != "metadata"}
    digest = digest_state(state)
    ensure(digest == meta["digest"], "Checkpoint drift")
    model = network()
    model.load_state_dict(state, strict=True)
    return model, meta


def digest_state(state):
    h = hashlib.sha256()
    for k, v in sorted(state.items()):
        h.update(k.encode())
        h.update(np.asarray(v).tobytes())
    return h.hexdigest()


def write(path, state, meta):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        np.savez(tmp, metadata=json.dumps(meta), **state)
    try:
        os.link(tmp.name, path)
    finally:
        os.unlink(tmp.name)


def train(root, output):
    output.mkdir(mode=0o700, exist_ok=True)
    output = private(output)
    x, y, ids = tensors(phys(root, True))
    config = identity()
    for seed in SEEDS:
        for window in WINDOWS:
            start = time.monotonic()
            path = checkpoint(output, window, seed)
            if not path.exists():
                state, epoch, score = fit(x[window], y, ids, seed)
                meta = dict(seed=seed, window=window, identity=config, epoch=epoch,
                            validation=score, digest=digest_state(state))
                write(path, state, meta)
            restore(path)
            print(f"{seed} {window} verified in {time.monotonic()-start:.1f}s", flush=True)


def setup():
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
    torch.use_deterministic_algorithms(True)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("physionet", type=Path)
    parser.add_argument("checkpoints", type=Path)
    args = parser.parse_args()
    setup()
    train(args.physionet, args.checkpoints)
