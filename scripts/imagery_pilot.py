"""Replay the locked eight-person pilot from one owner-supplied ZIP, offline.

Use the isolated environment from scripts/requirements-transfer.txt and run
python -I -B scripts/imagery_pilot.py /absolute/private/archive.zip
"""
from fractions import Fraction
from hashlib import sha256
from importlib.metadata import version
import json
import os
from pathlib import Path
import platform
import sys
import warnings

if __name__ == "__main__":
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"
    sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np
from scipy.signal import welch
from sklearn.exceptions import ConvergenceWarning
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

import imagery_pilot_source as source
from imagery_pilot_source import HZ, require


PLAN = "9407208aa2efa8077680a45d73517c0bdf534f66"
PLAN_SHA = "77e790d3127d99b503c0419261a1a29ad6e54c67a1cc3870e3a24020c9946960"
PACKAGES = {"numpy": "2.3.5", "scipy": "1.17.0", "scikit-learn": "1.8.0", "mne": "1.10.2"}
FEATURE_TOLERANCE = 1e-10
# A direct sum over Fourier modes 8 through 29. The endpoints are strictly
# inside (0, Nyquist), so each has the one-sided density factor of two.
SAMPLES = np.arange(HZ)
TAPER = (1 - np.cos(2 * np.pi * SAMPLES / HZ)) / 2
ANGLES = (2 * np.pi / HZ) * np.outer(SAMPLES, np.arange(8, 30))
COS, SIN = np.cos(ANGLES), np.sin(ANGLES)


def method():
    require(sha256((source.ROOT / "docs/IMAGERY-PILOT-PLAN.md").read_bytes()).hexdigest() == PLAN_SHA,
            "Pilot plan changed")
    require(sys.version_info[:2] == (3, 12) and all(version(k) == v for k, v in PACKAGES.items()),
            "Use the locked transfer environment")
    return {path.name: sha256(path.read_bytes()).hexdigest() for path in (Path(__file__), Path(source.__file__))}


def scipy_features(epoch):
    """Historical Welch estimator on the direct reader's physical values."""
    require(epoch.shape == (3, 400) and np.isfinite(epoch).all(), "Invalid spectral input")
    f, p = welch(epoch, fs=HZ, window="hann", nperseg=HZ, noverlap=80, nfft=HZ,
                 detrend="constant", scaling="density", average="mean", axis=1)
    return np.concatenate([np.log(p[:, (lo <= f) & (f < hi)].sum(axis=1) + 1e-12)
                           for lo, hi in ((8, 13), (13, 30))])


def direct_features(epoch):
    """Explicit trigonometric projection on the independent reader's samples."""
    require(epoch.shape == (3, 400) and np.isfinite(epoch).all(), "Invalid independent spectral input")
    frames = np.stack([epoch[:, start:start + HZ] for start in (0, 80, 160, 240)])
    tapered = (frames - frames.mean(axis=2, keepdims=True)) * TAPER
    powers = ((tapered @ COS) ** 2 + (tapered @ SIN) ** 2).mean(axis=0) * (2 / (HZ * TAPER.dot(TAPER)))
    bands = np.stack((powers[:, :5].sum(axis=1), powers[:, 5:].sum(axis=1)))
    return np.log(bands.ravel() + 1e-12)


def features(signal, other, start):
    first = scipy_features(signal[:, start:start + 400])
    second = direct_features(other[:, start:start + 400])
    require(np.allclose(first, second, rtol=0, atol=FEATURE_TOLERANCE), "Spectral implementations differ")
    return first, second


def trials(signal, other, events, person):
    previous, ordinal = 0, 0
    for i, (onset, duration, tag) in enumerate(events):
        if tag == "T0":
            continue
        ordinal += 1
        history = [previous, ordinal]
        previous = -1 if tag == "T1" else 1
        start = round((onset + 0.5) * HZ)
        if duration < 3 or start + 400 > signal.shape[1]:
            continue
        before = round((onset - 3) * HZ)
        pre = None
        if i and before >= 0:
            at, rest, code = events[i - 1]
            if (code == "T0" and round(at * HZ) <= before + 1
                    and abs(round((at + rest) * HZ) - round(onset * HZ)) <= 1):
                pre = features(signal, other, before)
        yield dict(person=person, label=previous, post=features(signal, other, start),
                   pre=pre, history=history)


def partition(rows):
    """No trial from either held-out person can contribute to feature scaling or fitting."""
    require(all(type(r["person"]) is int and r["person"] in range(8) and r["label"] in (-1, 1)
                for r in rows), "Unexpected trial coding")
    train = np.array([r["person"] < 6 for r in rows], dtype=bool)
    labels = np.array([r["label"] for r in rows], dtype=np.int8)
    supported = all({r["label"] for r in rows if r["person"] == i} == {-1, 1} for i in range(8))
    counts = dict(trainingTrials=int(train.sum()), testTrials=int((~train).sum()))
    return train, labels, supported, counts


def fit(data, train, y):
    pipeline = make_pipeline(StandardScaler(), LogisticRegression(
        solver="lbfgs", C=1, fit_intercept=True, max_iter=1000, tol=1e-4))
    with warnings.catch_warnings():
        warnings.simplefilter("error", ConvergenceWarning)
        pipeline.fit(data[train], y[train])
    return pipeline.predict(data[~train])


def predictions(rows, key, train, labels):
    x = np.array([r[key] for r in rows])
    if key == "history":
        return fit(x, train, labels)
    decisions = [fit(x[:, i, :], train, labels) for i in (0, 1)]
    require(np.array_equal(*decisions), "Decision disagreement across spectral methods")
    return decisions[0]


def score(y, guess):
    require(y.shape == guess.shape and y.ndim == 1 and set(y) == {-1, 1}
            and set(guess) <= {-1, 1}, "Invalid decision support")
    matrix = [[int(((y == actual) & (guess == predicted)).sum()) for predicted in (-1, 1)]
              for actual in (-1, 1)]
    recall = [Fraction(row[i], sum(row)) for i, row in enumerate(matrix)]
    return dict(confusion=matrix, recall=recall, balancedAccuracy=sum(recall) / 2)


def paired(y, post, control):
    diff = score(y, post)["balancedAccuracy"] - score(y, control)["balancedAccuracy"]
    improved = int(((post == y) & (control != y)).sum())
    lost = int(((control == y) & (post != y)).sum())
    require(int((post == y).sum()) - int((control == y).sum()) == improved - lost,
            "Paired decisions do not reconcile")
    return dict(balancedAccuracyChange=diff, improved=improved, lost=lost)


def historical(rows, reference):
    train, labels, supported, counts = partition(rows)
    require(supported and counts["trainingTrials"] == reference["training_trials"]
            and counts["testTrials"] == reference["test_trials"], "Pilot support mismatch")
    result = score(labels[~train], predictions(rows, "post", train, labels))
    require(result["confusion"] == reference["confusion_rows_actual_columns_predicted_T1_T2"]
            and abs(float(result["balancedAccuracy"]) - reference["balanced_accuracy"]) <= 1e-12,
            "Archived result did not reproduce")
    return dict(**counts, **result)


def controls(rows):
    paired_rows = [r for r in rows if r["pre"] is not None]
    train, labels, supported, counts = partition(paired_rows)
    if not supported:
        return dict(**counts, supported=False)
    y = labels[~train]
    post, pre, history = (predictions(paired_rows, k, train, labels) for k in ("post", "pre", "history"))
    return dict(**counts, supported=True, postCue=score(y, post), preCue=score(y, pre),
                cueHistory=score(y, history), postMinusPre=paired(y, post, pre),
                postMinusHistory=paired(y, post, history))


def report(path):
    code = method()
    rows = []
    samples = annotations = 0
    with source.archive(path) as z:
        reference = source.inventory(z)
        for i, key in enumerate(source.NAMES):
            raw = z.read(key)
            signal, events = source.decode(raw)
            other = source.crosscheck(raw, signal, events, path.parent)
            samples += signal.size
            annotations += len(events)
            rows.extend(trials(signal, other, events, i // 3))
    original = historical(rows, reference)
    matched = controls(rows)
    compared = len(rows) + matched["trainingTrials"] + matched["testTrials"]
    require(code == method(), "Method drift")
    return dict(
        schema="cerebro-imagery-pilot-v1", plan=PLAN, planSha256=PLAN_SHA, codeSha256=code,
        software=dict(python=platform.python_version(), **PACKAGES),
        attribution="Uses information from Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet.",
        doi="10.13026/C28G6P", license="ODC-By 1.0",
        input=dict(archiveSha256=source.ARCHIVE, archiveBytes=source.SIZE,
                   manifestSha256=source.AUX["SHA256SUMS"], referenceSha256=source.AUX["result.json"],
                   recordings=len(source.NAMES), recordingBytes=source.TOTAL,
                   trainingPeople=6, testPeople=2, runs=[4, 8, 12]),
        checks=dict(samplesFromThreeLeads=samples, annotations=annotations, spectralWindows=compared,
                    featureComparisons=6 * compared, featureTolerance=FEATURE_TOLERANCE,
                    independentReadersAgree=True, spectralDecisionsAgree=True, reproducesArchive=True),
        metric="Pooled balanced accuracy. Actual rows and predicted columns in T1 (left), T2 (right) order.",
        historical=original, matched=matched,
        limits="Same two held-out people and same recordings in each comparison. Subset of the 327-file study. "
               "The private archive binds these bytes only. No independent publisher manifest or new cohort. "
               "Instruction labels and cue order cannot establish voluntary movement or clinical performance.")


def offline(event, _args):
    if event in {"socket.connect", "socket.sendto", "socket.bind", "socket.getaddrinfo"}:
        raise PermissionError("Offline replay only")


if __name__ == "__main__":
    if not sys.flags.isolated or not sys.dont_write_bytecode or len(sys.argv) != 2:
        sys.exit("Run python -I -B scripts/imagery_pilot.py /absolute/private/archive.zip")
    import resource
    os.umask(0o077)
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    sys.addaudithook(offline)
    try:
        result = report(Path(sys.argv[1]))
    except source.Mismatch as exc:
        sys.exit(f"No report. {exc}")
    except Exception:
        sys.exit("No report. Inspect the private archive, reference software and reader checks.")
    print(json.dumps(result, sort_keys=True, indent=2, allow_nan=False, default=float))
