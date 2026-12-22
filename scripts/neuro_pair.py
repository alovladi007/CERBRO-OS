"""Synthetic-only paired EEG/MRI masked reconstruction smoke test for CPU or GPU."""
import argparse
import json

import numpy as np
import torch
from torch import nn


def paired_fixture():
    """Shared latent factors provide signal for a reproducible implementation check."""
    rng = np.random.default_rng(701)
    factors = rng.normal(size=(160, 4))
    def modality(width):
        return factors @ rng.normal(size=(4, width)) + 0.25*rng.normal(size=(160, width))
    return modality(20), modality(10)


def benchmark(device):
    if device not in ("cpu", "cuda") or (device == "cuda" and not torch.cuda.is_available()):
        raise RuntimeError("Requested compute device unavailable")
    torch.set_num_threads(1)
    torch.manual_seed(701)
    x, y = paired_fixture()
    a, b = x.shape[1], y.shape[1]
    data = torch.tensor(np.column_stack([x, y]), dtype=torch.float32, device=device)
    train = data[:120]
    z = (data-train.mean(0))/train.std(0)
    network = nn.Sequential(nn.Linear(a+b+2, 32), nn.GELU(), nn.Linear(32, 8),
                            nn.Linear(8, 32), nn.GELU(), nn.Linear(32, a+b)).to(device)
    opt = torch.optim.AdamW(network.parameters(), lr=0.008)
    def losses(rows):
        def predict(side):
            mask = rows.new_zeros((len(rows), 2))
            mask[:,side] = 1
            inputs = rows.clone()
            inputs[:, :a] = rows[:, :a] * mask[:, :1]
            inputs[:, a:] = rows[:, a:] * mask[:, 1:]
            return network(torch.cat([inputs,mask], 1))
        return ((predict(0)[:, a:]-rows[:, a:])**2).mean(), ((predict(1)[:, :a]-rows[:, :a])**2).mean()
    for _ in range(150):
        opt.zero_grad()
        loss = sum(losses(z[:120]))
        loss.backward()
        opt.step()
    network.eval()
    with torch.no_grad():
        held = z[120:]
        forward, reverse = losses(held)
        return dict(scope="synthetic-only", method="masked-paired-mlp-v1", seed=701, device=device,
                    trainPairs=120, testPairs=40, eegToMriMse=forward.item(), mriToEegMse=reverse.item(),
                    mriMeanBaselineMse=held[:,a:].square().mean().item(),
                    eegMeanBaselineMse=held[:,:a].square().mean().item())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--device", required=True, choices=["cpu","cuda"])
    print(json.dumps(benchmark(parser.parse_args().device), allow_nan=False, sort_keys=True))
