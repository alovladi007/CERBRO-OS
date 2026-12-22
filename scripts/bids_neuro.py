"""Offline EEG benchmarks and MRI feature extraction for research qualification."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import sys

import numpy as np

from bids_release_gate import (validate_review, verify_snapshot, select_inputs,
                               verify_input_bytes, check_validator, digest_file)
from bids_subject_split import build_subject_splits

TASKS = {"motor": (2, ("left", "right")), "sleep": (30, ("W", "N1", "N2", "N3", "REM"))}
BANDS = ((1, 4), (4, 8), (8, 13), (13, 30), (30, 40))


def check(ok):
    if not ok:
        raise ValueError("Review, dimensions, grouping or input quality check failed")


def spectrum(epoch, hz):
    """Mean log relative band powers by channel, two-second 50% overlapping Hann windows."""
    x = np.asarray(epoch, dtype=float)
    check(type(hz) is int and 100 <= hz <= 2048 and x.ndim == 2 and 1 <= len(x) <= 32
          and 2*hz <= x.shape[1] <= 30*hz and np.isfinite(x).all())
    windows = np.lib.stride_tricks.sliding_window_view(x, hz*2, axis=1)[:, ::hz]
    power = abs(np.fft.rfft((windows-windows.mean(axis=2, keepdims=True))*np.hanning(2*hz)))**2
    band = np.stack([power[:, :, 2*lo:2*hi].sum(axis=2) for lo, hi in BANDS], axis=-1)
    total = band.sum(axis=-1, keepdims=True)
    check(np.isfinite(total).all() and np.all(total > 0))
    return np.log(np.maximum(band/total, 1e-12)).mean(axis=1).ravel()


def connectivity(bold, atlas, confounds):
    """Regress nuisance terms, intercept and linear trend before ROI correlation."""
    labels = np.asarray(atlas)
    data = np.asarray(bold)
    c = np.asarray(confounds, dtype=float)
    check(data.ndim == 4 and labels.shape == data.shape[:-1] and data.size <= 60000000
          and labels.dtype.kind in 'iu' and labels.min() >= 0 and labels.max() <= 256
          and np.isfinite(data).all() and np.isfinite(c).all())
    frames = data.shape[-1]
    check(c.ndim == 2 and c.shape[0] == frames and 1 <= c.shape[1] <= 32
          and 30 <= frames <= 3000)
    regions = np.unique(labels[labels > 0])
    check(2 <= len(regions) <= 256)
    ts = np.array([data[labels == i].mean(axis=0, dtype=float) for i in regions]).T
    design = np.column_stack([np.ones(frames), np.linspace(-1, 1, frames), c])
    beta, _, rank, _ = np.linalg.lstsq(design, ts, rcond=None)
    check(rank == design.shape[1] and frames-rank >= 20)
    residual = ts-design@beta
    check(np.all(residual.std(axis=0) > 1e-10*np.maximum(1, ts.std(axis=0))))
    return np.corrcoef(residual.T)


def mri_features(t1, bold, atlas, confounds):
    """Use only pre-aligned NIfTI images. Never silently crop or resample."""
    check(len(t1.shape) == len(atlas.shape) == 3 and len(bold.shape) == 4
          and t1.shape == atlas.shape == bold.shape[:3] and 0 < np.prod(bold.shape) <= 60000000)
    for image in (t1, bold, atlas):
        check(np.isfinite(image.affine).all() and np.linalg.matrix_rank(image.affine) == 4
              and np.allclose(image.affine, atlas.affine, rtol=0, atol=1e-5))
    mask = atlas.get_fdata()
    check(np.isfinite(mask).all() and mask.min() >= 0 and mask.max() <= 256
          and np.array_equal(mask, np.round(mask)))
    labels = mask.astype(int)
    t = t1.get_fdata()
    check(np.isfinite(t).all())
    ids = np.unique(labels[labels > 0])
    corr = connectivity(bold.get_fdata(dtype=np.float32), labels, confounds)
    return np.r_[[np.median(t[labels == i]) for i in ids], corr[np.triu_indices(len(ids), 1)]]


def representation(train, *others):
    """Learn scaling and a low-rank basis from the training subjects only."""
    mu, sd = train.mean(0), train.std(0)
    scale = np.where(sd > 1e-10, sd, 1)
    _, singular, vt = np.linalg.svd((train-mu)/scale, full_matrices=False)
    dims = min(12, int(sum(singular > 1e-8)))
    check(dims > 0)
    return [((a-mu)/scale) @ vt[:dims].T for a in (train, *others)]


def classify(rows, task):
    """Rows are (subject, partition, integer label, feature vector)."""
    classes = len(TASKS[task][1])
    check(0 < len(rows) <= 20000)
    subjects, split, y, x = map(np.asarray, zip(*rows))
    check(y.dtype.kind in 'iu' and x.ndim == 2 and x.shape[1] <= 160 and np.isfinite(x).all())
    check(set(split) == {"train","validation","test"})
    check(all(len(set(split[subjects == s])) == 1 for s in set(subjects)))
    tr, val, test = [np.flatnonzero(split == k) for k in ("train","validation","test")]
    for idx in (tr, val, test):
        check(set(y[idx]) == set(range(classes)))
    train, valid, held = representation(x[tr], x[val], x[test])
    design = np.column_stack([np.ones(len(train)), train])
    targets = np.eye(classes)[y[tr]]
    penalty = np.eye(design.shape[1])
    penalty[0,0] = 0
    def evaluate(a, indices, coef):
        predicted = (np.column_stack([np.ones(len(a)), a])@coef).argmax(axis=1)
        matrix = np.zeros((classes, classes), dtype=int)
        np.add.at(matrix, (y[indices], predicted), 1)
        return dict(confusion=matrix.tolist(), balancedAccuracy=float(np.mean(matrix.diagonal()/matrix.sum(1))),
                    groups=len(set(subjects[indices])), epochs=len(indices))
    best = None
    for alpha in (0.1, 1., 10., 100.):
        coef = np.linalg.solve(design.T@design + alpha*penalty, design.T@targets)
        result = evaluate(valid, val, coef)
        if best is None or result["balancedAccuracy"] > best[0]["balancedAccuracy"]:
            best = result, alpha, coef
    return dict(task=task, labels=list(TASKS[task][1]), components=train.shape[1],
                penalty=best[1], validation=best[0], test=evaluate(held, test, best[2]),
                uniformChance=1/classes)


def eeg_benchmark(root, review, protocol, task, validator, validator_sha, key):
    accession, version, commit = validate_review(review, "eeg")
    check(review.get("benchmarkCleared") is True and review.get("modelTrainingCleared") is True
          and review.get("trainingTask") == task and len(protocol) <= 2**20
          and hashlib.sha256(protocol).hexdigest() == review.get("protocolSha256"))
    spec = json.loads(protocol)
    channels = spec["channels"]
    check(spec["commit"] == commit and spec["task"] == task and isinstance(channels,list)
          and 1 <= len(channels) <= 32 and len(set(channels)) == len(channels)
          and all(isinstance(ch,str) and ch for ch in channels))
    root, entries = verify_snapshot(Path(root), review)
    assignment, split = build_subject_splits(entries, "eeg", accession, commit, key)
    items = select_inputs(root, entries, "eeg", 16, 512*2**20)
    check(sum(i.payload.stat().st_size for i in items) <= 2**30)
    check(set(spec["events"]) == {i.logical.relative_to(root).as_posix() for i in items})
    check_validator(root, validator, validator_sha)
    import mne
    seconds, labels = TASKS[task]
    rows, hashes = [], set()
    features = {}
    for item in items:
        path = item.logical.relative_to(root)
        subject = path.parts[0]
        checksum = verify_input_bytes(root, item, 512*2**20)
        check(checksum not in hashes)
        hashes.add(checksum)
        events = spec["events"][path.as_posix()]
        check(0 < len(events) <= 2000 and len(rows)+len(events) <= 20000)
        with mne.io.read_raw_edf(str(item.logical), preload=False, infer_types=True, verbose="ERROR") as raw:
            hz = int(raw.info["sfreq"])
            check(hz == raw.info["sfreq"] and 100 <= hz <= 2048 and len(raw.ch_names) <= 256)
            eeg = {raw.ch_names[i] for i in mne.pick_types(raw.info, eeg=True, exclude="bads")}
            check(set(channels) <= eeg)
            end = 0
            for start, label in events:
                check(type(start) is int and end <= start and label in labels)
                end = start + seconds*hz
                check(end <= raw.n_times)
                epoch = raw.get_data(picks=channels, start=start, stop=end)
                h = hashlib.sha256(epoch.astype("<f8").tobytes()).digest()
                check(features.setdefault(h,subject) == subject)
                rows.append((subject,assignment[subject],labels.index(label),spectrum(epoch,hz)))
        check(checksum == verify_input_bytes(root, item, 512*2**20))
    verify_snapshot(root, review)
    return dict(method="cerbro-eeg-pca-ridge-v1", accession=accession, version=version, commit=commit,
                protocolSha256=review["protocolSha256"], validatorSha256=validator_sha,
                contentSha256=hashlib.sha256("".join(sorted(hashes)).encode()).hexdigest(),
                split=split, scores=classify(rows,task))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("root","review","protocol","task","validator","validator_sha"):
        p.add_argument(name)
    a = p.parse_args()
    try:
        check(Path(a.review).stat().st_size <= 32768 and Path(a.protocol).stat().st_size <= 2**20)
        result = eeg_benchmark(a.root, json.loads(Path(a.review).read_bytes()), Path(a.protocol).read_bytes(),
                               a.task, a.validator, a.validator_sha, os.environ["CEREBRO_SPLIT_KEY"])
        print(json.dumps(result, sort_keys=True, allow_nan=False))
    except Exception:
        sys.exit("EEG benchmark refused. Inspect permissions and input quality privately.")
