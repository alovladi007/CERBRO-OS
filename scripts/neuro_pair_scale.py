"""Larger synthetic paired EEG/imaging qualification with participant holdouts."""
import json

import numpy as np
import torch
from torch import nn


def fixture():
    rng = np.random.default_rng(701)
    groups = np.repeat(np.arange(512), 8)
    latent = rng.normal(size=(512, 12))[groups] + .6*rng.normal(size=(len(groups), 12))

    def modality(width):
        linear = latent @ rng.normal(size=(12, width)) / np.sqrt(12)
        return np.tanh(linear) + .15*rng.normal(size=linear.shape)

    return np.column_stack((modality(80), modality(48))), groups


def direction(a, b, n, v):
    model = nn.Sequential(nn.Linear(a.size(1), 96), nn.GELU(), nn.Linear(96, 16),
                          nn.Linear(16, 96), nn.GELU(), nn.Linear(96, b.size(1)))
    opt = torch.optim.AdamW(model.parameters(), lr=.003)
    best = float("inf")
    for epoch in range(1, 41):
        for indices in torch.randperm(n).split(128):
            opt.zero_grad()
            loss = (model(a[indices]) - b[indices]).square().mean()
            loss.backward()
            opt.step()
        with torch.no_grad():
            score = (model(a[n:v]) - b[n:v]).square().mean().item()
            if score < best:
                best, selected = score, epoch
                weights = {k: w.clone() for k, w in model.state_dict().items()}
    model.load_state_dict(weights)
    model.eval()
    with torch.no_grad():
        ridge = torch.linalg.solve(a[:n].T @ a[:n] + torch.eye(a.size(1)), a[:n].T @ b[:n])

        def mse(out):
            return (out - b[v:]).square().mean().item()

        return dict(epoch=selected, validationMse=best, networkMse=mse(model(a[v:])),
                    meanMse=mse(torch.zeros_like(b[v:])), ridgeMse=mse(a[v:] @ ridge),
                    shiftedMse=mse(model(a[v:].roll(8, 0))))


def benchmark():
    torch.manual_seed(701)
    torch.set_num_threads(1)
    raw, groups = fixture()
    train = raw[groups < 384]
    z = torch.tensor((raw - train.mean(0)) / train.std(0), dtype=torch.float32)
    x, y = z.split([80, 48], 1)
    n, v = len(train), int((groups < 448).sum())
    return dict(scope="synthetic-only", seed=701, groups=[384, 64, 64], pairs=[n, v-n, len(z)-v],
                eegToImaging=direction(x, y, n, v), imagingToEeg=direction(y, x, n, v))


if __name__ == "__main__":
    print(json.dumps(benchmark(), allow_nan=False, sort_keys=True, indent=2))
