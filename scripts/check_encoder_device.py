"""Compare the frozen encoder on generated windows with a CPU float64 reference."""
import argparse
import copy
from hashlib import sha256
import json
from pathlib import Path
import platform
import sys
import time

import numpy as np
import torch

import eeg_encoder

SEED = 8123
ATOL, RTOL = 2e-5, 1e-3


def run(model, windows, labels):
    # Evaluate gradients without stochastic dropout, activation-state updates or any fit.
    model.eval()
    logits = model(windows).flatten()
    loss = torch.nn.functional.binary_cross_entropy_with_logits(logits, labels)
    gradients = torch.autograd.grad(loss, tuple(model.parameters()))
    return (logits.detach(), loss.detach().reshape(1), torch.cat([g.flatten() for g in gradients]))


def compare(reference, result):
    metrics = {}
    for name, ref, actual in zip(('logits', 'loss', 'gradients'), reference, result, strict=True):
        actual = actual.cpu().double()
        if not torch.isfinite(actual).all() or not torch.isfinite(ref).all():
            raise ValueError('Non-finite numeric result')
        if actual.shape != ref.shape or not torch.allclose(actual, ref, atol=ATOL, rtol=RTOL):
            raise ValueError('Reference mismatch in ' + name)
        metrics[name] = float((actual-ref).abs().max())
    return metrics


def probe(device):
    if device not in ('cuda', 'cpu'):
        raise ValueError('Unknown device')
    if device == 'cuda' and not torch.cuda.is_available():
        raise RuntimeError('CUDA is unavailable. No GPU measurement was taken.')
    rng = np.random.default_rng(SEED)
    array = np.stack([eeg_encoder.preprocess(rng.standard_normal((10, samples)))
                      for samples in (320, 500, 1024) for _ in range(8)])
    x = torch.from_numpy(array[:, None])
    y = torch.arange(len(x)).remainder(2).float()
    with torch.random.fork_rng(devices=[]):
        torch.random.default_generator.manual_seed(SEED)
        model = eeg_encoder.network()
    ref = run(copy.deepcopy(model).double(), x.double(), y.double())
    meta = dict(type=device)
    if device == 'cuda':
        meta.update(name=torch.cuda.get_device_name(), cuda=torch.version.cuda,
                    capability=list(torch.cuda.get_device_capability()), cudnn=torch.backends.cudnn.version())
    net, xx, yy = model.to(device), x.to(device), y.to(device)
    metrics = compare(ref, run(net, xx, yy))
    if device == 'cuda':
        torch.cuda.synchronize()
        torch.cuda.reset_peak_memory_stats()
    times = []
    for _ in range(5):
        start = time.perf_counter()
        result = run(net, xx, yy)
        if device == 'cuda':
            torch.cuda.synchronize()
        times.append(time.perf_counter()-start)
        observed = compare(ref, result)
        metrics = {k: max(v, observed[k]) for k, v in metrics.items()}
    if device == 'cuda':
        meta['peakAllocatedBytes'] = torch.cuda.max_memory_allocated()
    return dict(schema='cerbro-encoder-device-v1', scope='generated-windows-only',
                seed=SEED, windows=len(x), measuredIterations=len(times),
                device=meta, python=platform.python_version(), torch=torch.__version__, numpy=np.__version__,
                cpuThreads=torch.get_num_threads(), protocol=eeg_encoder.PROTOCOL,
                sourceSha256={p.name: sha256(p.read_bytes()).hexdigest() for p in
                              (Path(eeg_encoder.__file__), Path(__file__))},
                inputSha256=sha256(array.astype('<f4').tobytes()).hexdigest(),
                reference='cpu-float64', absoluteTolerance=ATOL, relativeTolerance=RTOL,
                maxAbsoluteDifferences=metrics, medianBatchSeconds=float(np.median(times)))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--device', choices=['cpu', 'cuda'], required=True)
    args = p.parse_args()
    torch.set_num_threads(1)
    if args.device == 'cuda':
        torch.backends.cuda.matmul.allow_tf32 = False
        torch.backends.cudnn.allow_tf32 = False
    try:
        print(json.dumps(probe(args.device), allow_nan=False, sort_keys=True, indent=2))
    except (ValueError, RuntimeError) as exc:
        sys.exit(str(exc))
