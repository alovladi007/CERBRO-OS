"""Frozen masked-channel experiment on verified development EDFs. Release only aggregate output."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import os
import resource
import sys
from tempfile import NamedTemporaryFile
from time import monotonic

import numpy as np

import masked_controls as controls
import masked_eeg as original
from physionet_fetch import ensure, private

ROOT = Path(__file__).resolve().parents[1]
PLAN = "be702f0a35293d9096c5936e15a459568f0b69f4"
PLAN_HASH = "ff99a51e2d082ba0a718cce5928c4bb67471d4613ce887f85ff2483620fbe00d"
SEEDS = (311, 571, 809)
EPOCHS = 20
BATCH = 512
BOOTSTRAP = 24680
DRAWS = 10000
KEYS = ("mean", "ridge", "rotatedRidge", "combined", "rotatedCombined", "seed311", "seed571", "seed809")


def encode(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def fingerprint(*arrays):
    """Include boundaries and types, so concatenations and reshapes are distinguishable."""
    h = sha256()
    for a in arrays:
        a = np.ascontiguousarray(a)
        h.update(encode([a.shape, a.dtype.str]))
        h.update(memoryview(a).cast("B"))
    return h.hexdigest()


def pins():
    plan = ROOT/"docs/MASKED-RESIDUAL-PLAN.md"
    ensure(sha256(plan.read_bytes()).hexdigest() == PLAN_HASH, "Frozen plan changed")
    sources = ["masked_residual", "masked_eeg", "masked_controls", "eeg_training_cache",
               "packed_imagery", "physionet_fetch", "eeg_transfer", "physionet_imagery", "physionet_baseline"]
    return {name+".py": sha256((ROOT/"scripts"/(name+".py")).read_bytes()).hexdigest()
            for name in sources}


def prior():
    path = ROOT/"web/lib/masked-controls-evidence.mjs"
    report = json.loads(path.read_text().split("export const evidence = ")[1].strip().rstrip(";"))
    ensure(report["plan"] == controls.PLAN and report["training"] == original.cache.PIN,
           "Register the original control report")
    return report["windows"]


def task(x, channel, time, side, train):
    """Fit on training rows only. No common reference or mixing across time blocks."""
    n, channels, steps = x.shape
    ensure(channels in (4, 10) and steps == 4 and 0 <= channel < channels and
           side in (0, 1) and 0 <= time < 4 and train.shape == (n,) and train.dtype == bool
           and 0 < train.sum() < n and np.isfinite(x).all(), "Invalid masked block")
    visible = np.delete(x[:, :, time], channel, axis=1)
    a = visible[train]
    sd = a.std(axis=0)
    visible = (visible-a.mean(axis=0))/np.where(sd < 1e-12, 1., sd)
    y = x[:, channel, time].astype(float)
    offset = y[train].mean()
    z = visible[train]
    coef = np.linalg.solve(z.T@z+.01*len(z)*np.eye(z.shape[1]), z.T@(y[train]-offset))
    ridge = offset+visible@coef
    indicator = np.zeros((n, 6))
    indicator[:, side] = 1
    indicator[:, time+2] = 1
    design = np.column_stack((visible, indicator)).astype("<f4")
    return design, y, ridge, offset


def design(x, ids, targets, fold):
    ensure(len(ids) == len(x) and ids.dtype.kind in "iu" and ids.ndim == 1 and
           (x.shape[1], targets) in ((4, (0, 1)), (10, (0, 5))) and fold in range(5),
           "Inconsistent montage or split")
    train = ids % 5 != fold
    held = ~train
    ensure(not set(ids[train]).intersection(ids[held]), "Participant overlap")
    rows = [task(x, sensor, t, s, train) for s, sensor in enumerate(targets) for t in range(4)]
    features, y, ridge, means = map(np.stack, zip(*rows))
    width = features.shape[2]
    X = features[:, train].reshape(-1, width)
    residual = (y[:, train]-ridge[:, train]).reshape(-1).astype("<f4")
    test = features[:, held].reshape(-1, width)
    donors = controls.rotation(ids[held])
    errors = np.stack((y[:, held]-means[:, None], y[:, held]-ridge[:, held],
                       y[:, held]-ridge[:, held][:, donors]), axis=-1)
    return X, residual, test, y[:, held], ridge[:, held], donors, errors


def architecture(width):
    import torch.nn as nn
    ensure(width in (9, 15), "Invalid input width")
    return nn.Sequential(nn.Linear(width, 32), nn.Tanh(), nn.Linear(32, 16), nn.Tanh(), nn.Linear(16, 1))


def fit(X, y, seed):
    import torch
    ensure(X.dtype == y.dtype == np.float32 and y.shape == (len(X),) and len(X) > 0
           and np.isfinite(X).all() and np.isfinite(y).all() and seed in SEEDS, "Invalid training input")
    torch.manual_seed(seed)
    model = architecture(X.shape[1])
    generator = torch.Generator(device="cpu").manual_seed(seed)
    opt = torch.optim.AdamW(model.parameters(), lr=.001, weight_decay=.01,
                            betas=(.9, .999), eps=1e-8, foreach=False)
    samples, target = torch.from_numpy(X), torch.from_numpy(y)
    for _ in range(EPOCHS):
        order = torch.randperm(len(y), generator=generator)
        for ix in order.split(BATCH):
            opt.zero_grad(set_to_none=True)
            loss = (model(samples[ix]).flatten()-target[ix]).square().mean()
            loss.backward()
            opt.step()
        ensure(torch.isfinite(loss).item(), "Non-finite optimization")
    return model.eval()


def replay(model, x):
    """Independent affine/tanh computation in float64, using the exact stored float32 weights."""
    import torch
    with torch.no_grad():
        expected = model(torch.from_numpy(x)).flatten().numpy().astype(float)
    value = x.astype(float)
    state = model.state_dict()
    for layer in (0, 2, 4):
        w, b = (state[f"{layer}.{p}"].numpy().astype(float) for p in ("weight", "bias"))
        value = value@w.T+b
        if layer != 4:
            value = np.tanh(value)
    err = float(np.max(np.abs(value.ravel()-expected)))
    ensure(np.isfinite(err) and err <= 5e-5, "Independent neural evaluation disagrees")
    return expected, err


def pack(model):
    return b"".join(a.detach().numpy().astype("<f4").tobytes() for a in model.parameters())


def unpack(raw, width):
    import torch
    model = architecture(width)
    ensure(len(raw) == sum(p.numel()*4 for p in model.parameters()), "Unexpected state size")
    values = np.frombuffer(raw, dtype="<f4").copy()
    ensure(np.isfinite(values).all(), "Invalid network weights")
    at = 0
    with torch.no_grad():
        for param in model.parameters():
            count = param.numel()
            param.copy_(torch.from_numpy(values[at:at+count]).reshape(param.shape))
            at += count
    return model.eval()


def publish(path, data):
    """Publish a complete checkpoint without overwriting any prior writer."""
    with NamedTemporaryFile(dir=path.parent) as tmp:
        tmp.write(data)
        tmp.flush()
        os.fsync(tmp.fileno())
        os.link(tmp.name, path)
    d = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(d)
    finally:
        os.close(d)


def checkpoint(root, key, binding, X, y, test, seed, verify_only):
    path = root/(key+".weights")
    start = monotonic()
    meta = dict(binding=binding, key=key, seed=seed, epochs=EPOCHS, width=X.shape[1],
                inputs=fingerprint(X, y, test))
    exists = path.exists() or path.is_symlink()
    if exists:
        ensure(not path.is_symlink() and path.is_file() and path.stat().st_size < 20000 and
               not path.stat().st_mode & 0o077, "Unsafe checkpoint")
        payload = path.read_bytes()
        header, sep, raw = payload.partition(b"\n")
        ensure(sep and len(header) < 4096, "Invalid checkpoint")
        model = unpack(raw, X.shape[1])
    else:
        ensure(not verify_only, "A requested fit is absent")
        model = fit(X, y, seed)
        raw = pack(model)
    output, error = replay(model, test)
    expected = encode(dict(**meta, weights=sha256(raw).hexdigest(), outputs=fingerprint(output)))
    if exists:
        ensure(header == expected, "Input, method or prediction mismatch")
    else:
        candidate = expected+b"\n"+raw
        publish(path, candidate)
        ensure(path.read_bytes() == candidate, "Incomplete checkpoint")
    return output, error, dict(key=key, reused=exists, seconds=round(monotonic()-start, 4),
                               sha256=sha256(expected+b"\n"+raw).hexdigest())


def subject_mean(values, ids):
    people, freq = np.unique(ids, return_counts=True)
    ensure(np.array_equal(people, np.arange(len(people))) and np.isfinite(values).all()
           and values.ndim == 3 and values.shape[:2] == (8, len(ids)), "Invalid error table")
    # A slow grouped mean checks the vectorized calculation and the eight targets per trial.
    out = np.stack([np.bincount(ids, weights=column)/freq for column in values.mean(axis=0).T], axis=1)
    checked = np.stack([values[:, ids == person].mean(axis=(0, 1)) for person in people])
    ensure(np.allclose(out, checked, rtol=0, atol=1e-11), "Participant grouping failed")
    return out


def contrast(d, draws):
    n = len(d)
    ensure(draws.ndim == 2 and draws.shape[1] == n and draws.dtype.kind in "iu" and
           draws.min() >= 0 and draws.max() < n and np.isfinite(d).all(), "Bootstrap mismatch")
    boot = d[draws].mean(axis=1)
    offsets = n*np.arange(len(draws))[:, None]
    weights = np.bincount((draws+offsets).ravel(), minlength=n*len(draws)).reshape(draws.shape)
    ensure(np.allclose(boot, weights@d/n, rtol=0, atol=1e-12), "Bootstrap cross-check failed")
    return dict(mean=float(d.mean()), bootstrap95=np.quantile(boot, [.025, .975]).tolist(),
                improved=int((d < 0).sum()), tied=int((d == 0).sum()),
                byFold=[float(d[i::5].mean()) for i in range(5)])


def summarize(errors, ids, ref):
    scores = subject_mean(np.square(errors), ids)
    ensure(scores.shape == (60, len(KEYS)), "Incomplete participant losses")
    losses = dict(zip(KEYS, scores.mean(axis=0).tolist()))
    for key, old in (("mean", "mean"), ("ridge", "aligned"), ("rotatedRidge", "rotated")):
        ensure(losses[key] > 0 and abs(losses[key]-ref[old]["mse"]) < 1e-9,
               "Published linear baseline changed")
    draws = np.random.default_rng(BOOTSTRAP).integers(0, 60, (DRAWS, 60))
    return dict(mse=losses, change=contrast(scores[:, 3]-scores[:, 1], draws),
                rotatedChange=contrast(scores[:, 4]-scores[:, 2], draws),
                reduction=1-losses["combined"]/losses["ridge"])


def experiment(block, ids, targets, window, montage, binding, root, verify_only, audit, ref):
    errors = np.full((8, len(ids), len(KEYS)), np.nan)
    replay_max = 0.
    for fold in range(5):
        features, residual, test, truth, ridge, donors, base = design(block, ids, targets, fold)
        held = ids % 5 == fold
        ensure((np.isnan(errors[:, held])).all(), "Rescoring a held-out row")
        errors[:, held, :3] = base
        seeds = []
        for seed in SEEDS:
            key = f"{window}-{montage}-fold{fold}-{seed}"
            prediction, diff, log = checkpoint(root, key, binding, features, residual, test, seed, verify_only)
            seeds.append(prediction.reshape(truth.shape))
            replay_max = max(replay_max, diff)
            audit.append(log)
            print("Verified", len(audit), "of 60 fits", file=sys.stderr, flush=True)
        correction = np.mean(seeds, axis=0, dtype=np.float64)
        errors[:, held, 3] = truth-(ridge+correction)
        errors[:, held, 4] = truth-(ridge+correction)[:, donors]
        errors[:, held, 5:] = np.stack([truth-ridge-v for v in seeds], axis=2)
    result = summarize(errors, ids, ref)
    return dict(**result, maxReplayError=replay_max)


def run(source, training, root, *, verify_only=False):
    import torch
    from eeg_continue import lease
    import scipy
    torch.set_num_threads(1)
    torch.use_deterministic_algorithms(True)
    ensure(torch.get_default_dtype() == torch.float32 and sys.byteorder == "little", "Use reference CPU settings")
    start = monotonic()
    source, root = private(source), private(root)
    ensure(root != source and root != training.resolve().parent, "Separate private checkpoint directory required")
    source_pins = pins()
    versions = dict(numpy=np.__version__, scipy=scipy.__version__, torch=str(torch.__version__),
                    python=".".join(map(str, sys.version_info[:3])))
    method = dict(protocol=PLAN, planSha256=PLAN_HASH, trainingSha256=original.cache.PIN,
                  files=source_pins, versions=versions, seeds=SEEDS, batch=BATCH, epochs=EPOCHS)
    binding = sha256(encode(method)).hexdigest()
    ref = prior()
    audit, results = [], {}
    with lease(root):
        pinned = original.cache.load(training, mapped=True)
        windows = original.extract(source, pinned, transform=controls.channels, rows=14)
        for w in ("post", "pre"):
            block = windows[w]
            results[w] = {}
            for name, x, targets in (("bipolar", block[:, 10:], (0, 1)), ("original", block[:, :10], (0, 5))):
                # Verify all three historical errors before fitting this condition.
                preflight = controls.score(x, pinned["ids"], targets)
                for k in ("mean", "aligned", "rotated"):
                    ensure(abs(preflight[k]["mse"]-ref[w][name][k]["mse"]) < 1e-9, "Control mismatch")
                results[w][name] = experiment(x, pinned["ids"], targets, w, name, binding, root,
                                               verify_only, audit, ref[w][name])
    ensure(len(audit) == len(set(r["key"] for r in audit)) == 60, "Incomplete comparison")
    report = dict(schema="cerebro-masked-residual-v1", method=method, binding=binding, results=results,
                  people=60, trials=2692, tasks=8, folds=5, fits=len(audit), draws=DRAWS, seed=BOOTSTRAP,
                  primary="post/bipolar/change", source="Schalk G, EEGMMIDB 1.0.0. PhysioNet, ODC-By 1.0.",
                  doi="10.13026/C28G6P")
    private_log = dict(binding=binding, fits=audit, elapsedSeconds=round(monotonic()-start, 4),
                       peakRssKiB=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
                       reportSha256=sha256(encode(report)).hexdigest())
    return report, private_log


if __name__ == "__main__":
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("source", "training", "root", "log"):
        p.add_argument(name, type=Path)
    p.add_argument("--verify-only", action="store_true")
    args = p.parse_args()
    private(args.log.parent)
    ensure(not args.log.exists() and not args.log.is_symlink(), "Choose a fresh private log file")
    result, record = run(args.source, args.training, args.root, verify_only=args.verify_only)
    publish(args.log, encode(record)+b"\n")
    print(json.dumps(result, allow_nan=False, indent=2))
