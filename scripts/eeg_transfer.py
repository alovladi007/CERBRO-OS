"""Offline external transfer of left/right hand instruction classifiers. Aggregate output only."""
import argparse
from collections import Counter
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
import sys
import tempfile

import mne
import numpy as np
import scipy
from scipy.io import loadmat
from scipy.linalg import eigh
from scipy.signal import windows

import graz_fetch
import physionet_baseline as baseline
import physionet_imagery as mi
import physionet_fetch as source
from physionet_fetch import ensure, private

PROTOCOL = "2601ed3a813e535deb79faaf81e02bbfc05a9413"
GRAZ = "FZ FC3 FC1 FCZ FC2 FC4 C5 C3 C1 CZ C2 C4 C6 CP3 CP1 CPZ CP2 CP4 P1 PZ P2 POZ".split()
PICKS = [GRAZ.index(c) for c in mi.CHANNELS]
FEATURES = ("post", "pre", "sequence", "spatial", "earlySpatial")
DRAWS = 10_000


def local(x):
    return np.stack([x[i] - x[i+1:i+5].mean(axis=0) for i in (0, 5)])


def features(x):
    """Ten channels by two seconds, sensor power and common-average covariance."""
    ensure(x.shape in ((10, 320), (10, 500)) and np.isfinite(x).all(), "Invalid epoch")
    c = np.vstack([local(x), x - x.mean(axis=0)])
    n = x.shape[1]
    w = windows.hann(n, sym=False)
    spectrum = np.fft.rfft((c - c.mean(axis=1, keepdims=True)) * w, axis=1)
    bands, covs = [], []
    for lo, hi in mi.BANDS:
        block = spectrum[:, 2*lo:2*hi]
        log = np.log10(np.maximum(1e-12, 2 * (abs(block[:2])**2).sum(axis=1) / (n * (w @ w))))
        bands.append(log[0] - log[1])
        cov = (block[2:] @ block[2:].conj().T).real
        ensure(np.trace(cov) > 0, "Zero spectral covariance")
        covs.append(cov / np.trace(cov))
    return np.array(bands), np.array(covs)


def electrodes(data):
    with tempfile.TemporaryDirectory() as tmp:
        file = Path(tmp) / "recording.edf"
        file.write_bytes(data)
        edf = mne.io.read_raw_edf(file, preload=True, verbose="ERROR")
    names = [s.upper().rstrip(".") for s in edf.ch_names]
    return edf.get_data(picks=[names.index(c) for c in mi.CHANNELS], units="uV")


def physionet(root):
    checks = source.inventory(source.verified(root / source.INDEX, source.PIN), imagery=True)
    train, held = [], []
    for subject in baseline.SUBJECTS:
        person = []
        for run in mi.RUNS:
            name = f"{subject}R{run:02}.edf"
            data = source.verified(root / name, checks[name])
            parsed = mi.read(data)
            if parsed is None:
                continue
            signal, events = parsed
            x = electrodes(data)
            ensure(np.array_equal(local(x), signal), "Montage mismatch")
            onsets = [at for at, _, code in events if code != "T0"]
            for row in mi.trials(signal, events, run, Counter()):
                at = onsets[row["sequence"][1] - 1]
                for k, field, start in (("post", "spatial", at+120), ("pre", "earlySpatial", at-360)):
                    value, row[field] = features(x[:, start:start+320])
                    ensure(np.allclose(value, row[k], rtol=0, atol=1e-9), "Spectral mismatch")
                person.append(row)
        if mi.eligible(person):
            (train if subject in baseline.TRAIN else held).append(person)
    ensure((len(train), len(held), sum(map(len, train)), sum(map(len, held))) ==
           (60, 43, 2692, 1918), "Source study drift")
    return train, held


def graz_run(block, audit):
    starts, labels, flags = (np.asarray(block[k]) for k in ("trial", "y", "artifacts"))
    ensure(block["fs"] == 250 and list(block["classes"]) == ["left hand", "right hand", "feet", "tongue"]
           and starts.shape == labels.shape == flags.shape == (48,)
           and starts.dtype.kind in "iu" and np.all(starts >= 1)
           and np.all(np.diff(starts.astype(int)) >= 1500)
           and np.isin(flags, [0, 1]).all() and Counter(labels) == dict.fromkeys(range(1, 5), 12),
           "Invalid task events")
    x = np.asarray(block["X"])
    ensure(x.ndim == 2 and x.shape[1] == 25 and np.isfinite(x).all(), "Invalid sensors")
    rows = []
    previous = 0
    for i, (onset, y, artifact) in enumerate(zip(starts, labels, flags), 1):
        sequence = [previous, i]
        previous = {1: -1, 2: 1}.get(y, 0)
        if not previous:
            audit["other"] += 1
            continue
        audit["hand"] += 1
        if artifact:
            audit["marked"] += 1
            continue
        start = int(onset) - 1
        if start + 1250 > len(x):
            audit["timing"] += 1
            continue
        pre, post = (x[a:a+500, PICKS].T for a in (start, start+750))
        spans = np.ptp(np.stack([local(pre), local(post)]), axis=-1)
        if not ((spans >= 1-1e-9) & (spans <= 300+1e-9)).all():
            audit["amplitude"] += 1
            continue
        eog = x[start+750:start+1250, 22:]
        t = (np.arange(500) - 249.5) / 250
        eye = np.r_[eog.mean(axis=0), eog.std(axis=0), (t @ eog) / (t @ t)]
        early, early_cov = features(pre)
        late, late_cov = features(post)
        rows.append(dict(label=previous, sequence=sequence, eye=eye, pre=early, post=late,
                         earlySpatial=early_cov, spatial=late_cov))
    return rows


def graz(root):
    audit = Counter(dict.fromkeys(["hand", "other", "timing", "marked", "amplitude"], 0))
    days = {"T": [], "E": []}
    for day in days:
        for i in range(1, 10):
            content = graz_fetch.verified(root, f"A0{i}{day}.mat")
            blocks = loadmat(content, simplify_cells=True)["data"]
            ensure(len(blocks) >= 6 and all(np.size(b["trial"]) == 0 for b in blocks[:-6]),
                   "Unexpected calibration block")
            person = [row for block in blocks[-6:] for row in graz_run(block, audit)]
            ensure(all(sum(row["label"] == y for row in person) >= 20 for y in (-1, 1)),
                   "Insufficient target trials per class")
            days[day].append(person)
    return days, dict(audit)


def filters(covs, y):
    ensure(set(y) == {-1, 1} and covs.shape == (len(y), 3, 10, 10), "Invalid training inputs")
    left, right = [.9 * covs[y == side].mean(axis=0) + .01 * np.eye(10) for side in (-1, 1)]
    return np.stack([eigh(a, a + b)[1][:, [0, 1, -2, -1]] for a, b in zip(left, right)])


def project(covs, basis):
    variances = ((covs @ basis) * basis).sum(axis=-2)
    return np.log10(np.maximum(variances, 1e-12)).reshape(len(covs), -1)


def decode(x, y, held):
    if x.ndim == 4:
        basis = filters(x, y)
        x, held = project(x, basis), project(held, basis)
    mean, std = x.mean(axis=0), x.std(axis=0)
    std[std < 1e-10] = 1
    z = (x - mean) / std
    w = np.linalg.solve(z.T @ z + 10 * np.eye(x.shape[1]), z.T @ (y - y.mean()))
    scores = ((held - mean) / std) @ w + y.mean()
    ensure(np.isfinite(scores).all(), "Nonfinite scores")
    return np.where(scores >= 0, 1, -1)


def column(people, key):
    return np.array([r[key] for person in people for r in person], dtype=float)


def assess(training, held, models=FEATURES):
    boundaries = np.cumsum(list(map(len, held)))[:-1]
    y = column(training, "label")
    result = {}
    for key in models:
        estimates = decode(column(training, key), y, column(held, key))
        result[key] = np.stack([mi.matrix(p, q) for p, q in zip(held, np.split(estimates, boundaries))])
    return result


def accuracy(matrices):
    return (np.diagonal(matrices, axis1=1, axis2=2) / matrices.sum(axis=2)).mean(axis=1)


def summarize(results):
    scores = {key: accuracy(values) for key, values in results.items()}
    n = len(scores["post"])
    draws = np.random.default_rng(742).integers(n, size=(DRAWS, n))
    models = {}
    for name, v in scores.items():
        models[name] = dict(balancedAccuracy=float(v.mean()), bootstrap95=mi.interval(v, draws),
                            above=int((v > .5+1e-12).sum()), below=int((v < .5-1e-12).sum()),
                            tied=int((abs(v-.5) <= 1e-12).sum()), confusion=results[name].sum(axis=0).tolist())
    contrasts = [("post", "pre"), ("post", "sequence"), ("spatial", "post"),
                 ("spatial", "earlySpatial"), ("post", "transferLocal"), ("spatial", "transferSpatial")]
    differences = {}
    for a, b in contrasts:
        if a in scores and b in scores:
            d = scores[a] - scores[b]
            differences[a+"-"+b] = dict(change=float(d.mean()), bootstrap95=mi.interval(d, draws))
    return dict(participants=n, trials=int(results["post"].sum()), models=models, differences=differences)


def sign_flip(v):
    ensure(len(v) == 9, "Expected nine target participants")
    signs = np.array(list(product((-1, 1), repeat=len(v))))
    return float(np.mean(abs(signs @ v) >= abs(v.sum()) - 1e-12))


def refit_intervals(train, target, iterations=DRAWS):
    rng = np.random.default_rng(743)
    starts = np.cumsum([0] + list(map(len, train)))
    indices = [np.arange(a, b) for a, b in zip(starts, starts[1:])]
    y, truth = column(train, "label"), column(target, "label")
    data = [(column(train, k), column(target, k)) for k in ("post", "spatial")]
    counts = np.array(list(map(len, target)))
    offsets = np.cumsum(np.r_[0, counts[:-1]])
    sides = [truth == side for side in (-1, 1)]
    sizes = [np.add.reduceat(mask, offsets) for mask in sides]
    result = np.empty((iterations, 2))
    for i in range(iterations):
        a = np.concatenate([indices[j] for j in rng.integers(len(train), size=len(train))])
        b = rng.integers(len(target), size=len(target))
        for k, (x, held) in enumerate(data):
            correct = decode(x[a], y[a], held) == truth
            recalls = [np.add.reduceat(correct & mask, offsets) / size for mask, size in zip(sides, sizes)]
            result[i, k] = np.mean((recalls[0] + recalls[1])[b]) / 2
        if (i+1) % 1000 == 0:
            print(f"{i+1} refits complete", file=sys.stderr, flush=True)
    intervals = np.quantile(np.c_[result, result[:, 1] - result[:, 0]], [.025, .975], axis=0)
    return dict(draws=iterations, seed=743, post=intervals[:, 0].tolist(),
                spatial=intervals[:, 1].tolist(), difference=intervals[:, 2].tolist())


def analyze(phys, target):
    train, held = physionet(private(phys))
    source_results = summarize(assess(train, held))
    ensure(source_results["models"]["post"]["confusion"] == [[555, 416], [401, 546]],
           "Source decisions did not reproduce the earlier confusion matrix")
    days, audit = graz(private(target))
    predictions = {k: assess(train, group) for k, group in days.items()}
    joint = {k: predictions["T"][k] + predictions["E"][k] for k in FEATURES}
    calibration = [assess([a], [b], (*FEATURES, "eye")) for a, b in zip(days["T"], days["E"])]
    personal = {k: np.concatenate([p[k] for p in calibration]) for k in calibration[0]}
    personal.update(transferLocal=predictions["E"]["post"], transferSpatial=predictions["E"]["spatial"])
    pooled = [a + b for a, b in zip(days["T"], days["E"])]
    return dict(schema="cerbro-eeg-transfer-v1", protocol=PROTOCOL, audit=audit,
                sourceStudy=source.PIN, sourceTraining=dict(people=len(train), trials=sum(map(len, train))),
                sourceTest=source_results, external=summarize(joint), calibrated=summarize(personal),
                byDay={k: summarize(p) for k, p in predictions.items()},
                exactP=sign_flip(accuracy(joint["post"]) - .5), refit=refit_intervals(train, pooled),
                sha256={p.name: sha256(p.read_bytes()).hexdigest() for p in
                        [graz_fetch.LOCK, Path(__file__), Path(mi.__file__), Path(baseline.__file__),
                         Path(source.__file__), Path(graz_fetch.__file__)]},
                versions=dict(mne=mne.__version__, numpy=np.__version__, scipy=scipy.__version__),
                attribution=["Schalk G (2009), PhysioNet EEGMMIDB 1.0.0, doi:10.13026/C28G6P, ODC-By 1.0",
                             "Brunner et al., Graz University of Technology, BNCI 001-2014, CC BY-ND 4.0"],
                limitations="Visual and hand instructions coincide. Nine external participants. No clinical validation.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phys", type=Path)
    parser.add_argument("graz", type=Path)
    args = parser.parse_args()
    print(json.dumps(analyze(args.phys, args.graz), sort_keys=True, allow_nan=False, indent=2))
