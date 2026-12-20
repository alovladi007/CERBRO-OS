"""Frozen PhysioNet to Cho2017 transfer. No resampling of the spectral inputs."""
from collections import Counter
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np
import scipy
from scipy.signal import periodogram, windows

import cho_fetch
import eeg_transfer as eeg
from physionet_fetch import private, ensure

PROTOCOL = "a30785500df50508bf4b04aa3bbabed0cc8c5792"
AMENDMENT = "e9a522a2ce7b9d58f01c2dc5479ad94f5be7e9fc"
GAIN = 32.0
KEYS = ("spatial", "earlySpatial", "post", "pre")


def spectral(x):
    ensure(x.shape == (10, 1024) and np.isfinite(x).all(), "Invalid two-second window")
    f, power = periodogram(eeg.local(x), fs=512, window="hann", axis=-1)
    avg = x-x.mean(axis=0)
    z = np.fft.rfft((avg-avg.mean(axis=1, keepdims=True))*windows.hann(1024, sym=False))
    values, covs = [], []
    for lo, hi in eeg.mi.BANDS:
        mask = (f >= lo) & (f < hi)
        log = np.log10(np.maximum(power[:, mask].sum(axis=1)*.5, 1e-12))
        values.append(log[0]-log[1])
        c = z[:, mask]
        v = c.real @ c.real.T + c.imag @ c.imag.T
        ensure(np.trace(v) > 0, "Empty spatial feature")
        covs.append(v/np.trace(v))
    return np.array(values), np.stack(covs)


def trials(data, audit, transform=None, *, screen=True):
    person = []
    for side, y in (("left", -1), ("right", 1)):
        n = len(data["marker"])
        ensure(data[side].shape == (14, n*3584), "Wrong trial dimensions")
        voltage, muscle = [set(data[side+"_"+k]) for k in ("voltage", "mi")]
        audit["original"] += n
        audit["voltage"] += len(voltage)
        audit["muscle"] += len(muscle)
        audit["both"] += len(voltage & muscle)
        for i in range(n):
            if i in voltage or i in muscle:
                continue
            a = 3584*i
            pre, post = [data[side][:, t:t+1024].astype(float) for t in (a, a+1408)]
            ensure(np.isfinite(pre).all() and np.isfinite(post).all(), "Nonfinite retained trial")
            pre[:10] /= GAIN
            post[:10] /= GAIN
            spans = np.ptp([eeg.local(w[:10]) for w in (pre, post)], axis=-1)
            if screen and not ((spans >= 1-1e-9) & (spans <= 300+1e-9)).all():
                audit["amplitude"] += 1
                continue
            row = dict(label=y)
            for samples, scalar, cov, emg, raw in ((pre, "pre", "earlySpatial", "musclePre", "before"),
                                                   (post, "post", "spatial", "muscle", "after")):
                row[scalar], row[cov] = spectral(samples[:10])
                row[emg] = np.log10(np.maximum(np.var(samples[10:], axis=1), 1e-12))
                if transform:
                    row[raw] = transform(samples[:10])
            person.append(row)
    return person


def cohort(root, transform=None, *, screen=True):
    people = []
    audit = Counter(dict.fromkeys(("original", "voltage", "muscle", "both", "amplitude",
                                  "excluded", "excludedTrials"), 0))
    for name, meta in cho_fetch.manifest().items():
        data = cho_fetch.read_cache(root, name, meta)
        person = trials(data, audit, transform, screen=screen)
        if all(sum(r["label"] == label for r in person) >= 20 for label in (-1, 1)):
            people.append(person)
        else:
            audit["excluded"] += 1
            audit["excludedTrials"] += len(person)
    ensure(len(people) >= 30, "Too few eligible participants")
    return people, dict(audit)


def muscle_controls(people):
    predictions = [eeg.assess(people[:i]+people[i+1:], [p], ("muscle", "musclePre"))
                   for i, p in enumerate(people)]
    return {k: np.concatenate([prediction[k] for prediction in predictions]) for k in predictions[0]}


def learning_curves(train, tests, repeats=2000):
    sizes = (5, 10, 20, 30, 40, 50)
    ensure(len(train) == 60, "Unexpected number of training people")
    boundaries = np.cumsum([0] + list(map(len, train)))
    indices = [np.arange(a, b) for a, b in zip(boundaries, boundaries[1:])]
    grouped = [person for study in tests.values() for person in study]
    counts = list(map(len, grouped))
    offsets = np.cumsum([0]+counts[:-1])
    y, truth = eeg.column(train, "label"), eeg.column(grouped, "label")
    scores = {}
    for side in (-1, 1):
        mask = truth == side
        scores[side] = mask / np.repeat(np.add.reduceat(mask, offsets), counts)
    weights = .5*(scores[-1]+scores[1])
    locations = np.repeat(np.arange(len(tests)), list(map(len, tests.values())))
    summary = {}
    for method in ("post", "spatial"):
        x, held = eeg.column(train, method), eeg.column(grouped, method)
        draws = np.empty((repeats, len(sizes), len(tests)))
        orders = np.random.default_rng(745)
        for i in range(repeats):
            order = orders.permutation(len(train))
            for j, n in enumerate(sizes):
                idx = np.concatenate([indices[k] for k in order[:n]])
                pred = eeg.decode(x[idx], y[idx], held)
                values = np.add.reduceat(weights*(truth == pred), offsets)
                draws[i, j] = [values[locations == s].mean() for s in range(len(tests))]
            if (i+1) % 100 == 0:
                print(f"{i+1} of {repeats} {method} subset repetitions", file=sys.stderr, flush=True)
        summary[method] = {key: np.quantile(draws[:, :, j], [.025, .5, .975], axis=0).T.tolist()
                           for j, key in enumerate(tests)}
    return dict(sizes=list(sizes), repeats=repeats, seed=745, ranges=summary)


def analyze(phys, graz, root):
    train, _ = eeg.physionet(private(phys))
    days, _ = eeg.graz(private(graz))
    pooled = [a + b for a, b in zip(days["T"], days["E"])]
    people, audit = cohort(private(root))
    alternate, quality = cohort(private(root), screen=False)
    sensitivity = eeg.summarize(eeg.assess(train, alternate, KEYS))
    del alternate
    result = eeg.assess(train, people, KEYS)
    result.update(muscle_controls(people))
    centered = eeg.accuracy(result["spatial"]) - .5
    signs = np.random.default_rng(744).choice([-1., 1.], size=(99999, len(people)))
    tail = int(np.count_nonzero(abs(signs @ centered) >= abs(centered.sum())-1e-12))
    print("Starting paired subject bootstrap", file=sys.stderr, flush=True)
    return dict(schema="cerbro-cho-transfer-v1", protocol=PROTOCOL, files=52, audit=audit,
                amendment=AMENDMENT, gain=GAIN, sensitivity=sensitivity, authorOnlyAudit=quality,
                external=eeg.summarize(result), signFlipP=(tail+1)/100000,
                refit=eeg.refit_intervals(train, people),
                curves=learning_curves(train, {"graz": pooled, "cho": people}),
                sha256={p.name: sha256(p.read_bytes()).hexdigest() for p in
                        [Path(__file__), Path(cho_fetch.__file__), cho_fetch.LOCK, Path(eeg.__file__)]},
                versions=dict(numpy=np.__version__, scipy=scipy.__version__),
                doi="10.5524/100295", attribution="Cho H, Ahn M, Ahn S, Kwon M, Jun SC (2017), GigaDB. "
                "Uses Schalk G (2009) EEGMMIDB 1.0.0, PhysioNet, doi:10.13026/C28G6P, ODC-By 1.0. "
                "Graz training-size analysis uses BNCI 001-2014, Brunner et al., Graz University of Technology, CC BY-ND 4.0.",
                limitations="Visual cues and labels coincide. Muscle controls use leave-one-person-out within Cho. "
                "No clinical or device validation.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("phys", "graz", "cho"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    print(json.dumps(analyze(args.phys, args.graz, args.cho), allow_nan=False, sort_keys=True, indent=2))
