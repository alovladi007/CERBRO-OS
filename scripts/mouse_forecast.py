"""Offline, subject-balanced causal waveform prediction on verified CC0 mouse NWB."""
from collections import defaultdict
from datetime import datetime
import hashlib
from io import BytesIO
import json
from pathlib import Path
import sys

import h5py
import numpy as np

from dandi_public import RELEASES, LOCK_SHA256, data_root, load_lock, verified_bytes, require

HISTORY = 40
LEADS = (5, 20)
STRIDE = 5
RIDGE = 1e-5
RATE = 10000
METHOD = "mouse-current-clamp-ridge-v2"


def sweep_stats(values, rate):
    """Return normalized second moments. All regressors end at sample t."""
    require(rate in (RATE, 2 * RATE))
    v = np.asarray(values, dtype=np.float64)
    require(v.ndim == 1 and len(v) <= 200000 and np.isfinite(v).all())
    if rate == RATE * 2:
        v = v[:len(v)//2*2].reshape(-1, 2).mean(axis=1)
    sd = np.std(v)
    require(np.isfinite(sd) and sd > 0 and len(v) >= HISTORY + max(LEADS))
    frames = np.lib.stride_tricks.sliding_window_view(v, HISTORY + max(LEADS))[::STRIDE]
    # Targets and history are relative to the last *observed* bin. No
    # normalization constants are needed at inference. SD only weights loss.
    indices = [*range(HISTORY - 1), *(HISTORY - 1 + lead for lead in LEADS)]
    a = (frames[:, indices] - frames[:, HISTORY - 1, None]) / sd
    return (a.T @ a) / len(a), len(a)


def trim_padding(raw):
    # Only a contiguous suffix of NaNs is padding. Reject internal gaps/infinity.
    finite = np.flatnonzero(np.isfinite(raw))
    require(len(finite) > 0)
    end = finite[-1] + 1
    require(np.isnan(raw[end:]).all() and np.isfinite(raw[:end]).all())
    return raw[:end]


def calibrate(raw, rate):
    # Independent windows on each side of the boundary. Neither normalization
    # nor any training target can see a single sample in the scoring half.
    split = len(raw) // 2
    calibration, _ = sweep_stats(raw[:split], rate)
    holdout, count = sweep_stats(raw[split:], rate)
    return evaluate(holdout, fit([calibration])), count


def group_key(n, subject, timestamp):
    # Howard et al. report 11 cells from 5 animals. The NWB IDs label
    # recordings, so keep all same-day cortical sessions together.
    if n == "000292":
        return datetime.fromisoformat(timestamp).date().isoformat()
    require(n == "001544")
    return subject


def corpus(root, n, entries, seen):
    groups = defaultdict(list)
    identifiers = {}
    calibrated = defaultdict(list)
    late_windows = 0
    windows = sweeps = samples = trimmed = padded = 0
    conversions = set()
    for entry in entries:
        data = verified_bytes(root / n / (entry["asset"] + ".nwb"), entry)
        with h5py.File(BytesIO(data), "r") as h:
            require(h["general/subject/species"][()] == b"Mus musculus")
            subject = h["general/subject/subject_id"][()].decode().strip()
            require(subject and subject not in seen["subjects"])
            timestamp = h["session_start_time"][()].decode() if n == "000292" else None
            key = group_key(n, subject, timestamp)
            require(identifiers.setdefault(subject, key) == key)
            require(len(h["acquisition"]) > 0)
            for series in h["acquisition"].values():
                d = series["data"]
                require(series.attrs["neurodata_type"] == "CurrentClampSeries"
                        and d.attrs["unit"] == "volts" and d.ndim == 1 and d.size <= 200000)
                rate = float(series["starting_time"].attrs["rate"])
                conversions.add(float(d.attrs["conversion"]))
                raw = trim_padding(d[:])
                trimmed += d.size - len(raw)
                padded += int(d.size != len(raw))
                fingerprint = hashlib.sha256(raw.astype("<f8").tobytes()).digest()
                require(fingerprint not in seen["traces"])
                seen["traces"].add(fingerprint)
                moments, count = sweep_stats(raw, rate)
                groups[key].append(moments)
                errors, late = calibrate(raw, rate)
                calibrated[key].append(errors)
                late_windows += late
                windows += count
                sweeps += 1
                samples += len(raw)
    require(len(identifiers) == RELEASES[n][4])
    require(len(groups) == (5 if n == "000292" else 21))
    seen["subjects"].update(identifiers)
    posthoc = np.stack([np.mean(calibrated[key], axis=0) for key in sorted(calibrated)])
    return (np.stack([np.mean(groups[key], axis=0) for key in sorted(groups)]),
            dict(accession=n, version=RELEASES[n][0],
                 exploratoryCalibration=dict(scoredWindows=late_windows, results=summarize(posthoc, True)),
                 files=len(entries), reportedIds=len(identifiers), groups=len(groups),
                 grouping="recording-date" if n == "000292" else "subject-id",
                 sweeps=sweeps, samples=samples, windows=windows, paddedSweeps=padded, trimmedSamples=trimmed, conversionFactors=sorted(conversions)))


def fit(groups):
    avg = np.mean(groups, axis=0)
    k = HISTORY - 1
    return np.linalg.solve(avg[:k, :k] + RIDGE * np.eye(k), avg[:k, k:])


def evaluate(group, weights):
    residual = np.vstack([weights, -np.eye(len(LEADS))])
    model = np.diag(residual.T @ group @ residual)
    baseline = np.diag(group)[-len(LEADS):]
    require(np.isfinite(model).all() and np.all(model >= -1e-12) and np.all(baseline > 0))
    return np.stack([np.maximum(model, 0), baseline])


def cross_validate(groups):
    require(len(groups) >= 3)
    return np.stack([evaluate(g, fit(np.delete(groups, i, axis=0))) for i, g in enumerate(groups)])


def summarize(errors, bootstrap=False):
    model, baseline = np.sqrt(errors.mean(axis=0))
    results = []
    for i, lead in enumerate(LEADS):
        row = dict(leadMs=lead / 10, nrmse=model[i], persistenceNrmse=baseline[i],
                   reductionPct=100 * (1 - model[i] / baseline[i]),
                   betterGroups=int(np.sum(errors[:, 0, i] < errors[:, 1, i])))
        if bootstrap:
            rng = np.random.default_rng(20261212)
            pairs = rng.integers(0, len(errors), size=(10000, len(errors)))
            boot = np.sqrt(errors[pairs, :, i].mean(axis=1))
            row["pairedBootstrap95Pct"] = np.percentile(100*(1-boot[:, 0]/boot[:, 1]), [2.5, 97.5]).tolist()
        results.append(row)
    return results


def train(directory):
    root = data_root(directory)
    lock = load_lock()
    seen = {"subjects": set(), "traces": set()}
    dev, development = corpus(root, "001544", lock["001544"]["assets"], seen)
    development["results"] = summarize(cross_validate(dev))
    weights = fit(dev)
    # Freeze coefficients before reading the second release.
    external, test = corpus(root, "000292", lock["000292"]["assets"], seen)
    test["results"] = summarize(np.stack([evaluate(group, weights) for group in external]), True)
    # Exploratory model after observing the transfer failure. The second study
    # is now part of development and cannot serve as an external test of this fit.
    pooled = np.concatenate((dev, external))
    withheld = cross_validate(pooled)
    joint = dict(weights=fit(pooled).T.tolist(), results=summarize(withheld),
                 byStudy={"001544": summarize(withheld[:len(dev)]),
                          "000292": summarize(withheld[len(dev):])})
    return dict(exploratoryPooled=joint, method=METHOD, manifestSha256=LOCK_SHA256, rateHz=RATE,
                historyBins=HISTORY, strideBins=STRIDE, leads=list(LEADS), ridge=RIDGE,
                development=development, external=test, weights=weights.T.tolist())


def module(report):
    payload = json.dumps(report, sort_keys=True, allow_nan=False, indent=2)
    digest = hashlib.sha256(payload.encode()).hexdigest()
    return (f"// Generated by scripts/mouse_forecast.py. Aggregate model only.\n"
            f"export const reportSha256 = '{digest}';\nexport const report = {payload};\n")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: mouse_forecast.py VERIFIED_DATA_DIRECTORY")
    sys.stdout.write(module(train(Path(sys.argv[1]))))
