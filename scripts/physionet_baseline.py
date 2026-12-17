"""Offline EEGMMIDB participant-held-out benchmark. No private rows in the report."""
from hashlib import sha256
import tempfile
import json
from pathlib import Path
import sys

import mne
import numpy as np
import scipy
from scipy.signal import periodogram, firwin
from scipy.stats import binomtest

from physionet_fetch import INDEX, PIN, ensure, inventory, private, verified

PROTOCOL = "9c6fa99b983b39a235e2def98f8a9ddf047352ee"
AMENDMENT = "b7d22bb1ba891721f170b08c6431da7d0869188d"
TAPS = firwin(481, [1, 40], fs=160, pass_zero=False, window="hann")
CHANNELS = ("O1", "OZ", "O2", "PZ")
BANDS = ((4, 8), (8, 13), (13, 30))
SUBJECTS = tuple(f"S{i:03}" for i in range(1, 110))


def rank(subject):
    return sha256(("cerbro-eegmmidb-v1|"+subject).encode("ascii")).hexdigest()


TRAIN = frozenset(sorted(SUBJECTS, key=rank)[:64])


def read(raw):
    ensure(raw[192:197] == b"EDF+C", "Continuous EDF+ required")
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp)/"verified.edf"
        path.write_bytes(raw)
        recording = mne.io.read_raw_edf(path, preload=True, verbose="ERROR")
    names = [s.rstrip(".").upper() for s in recording.ch_names]
    ensure(len(names) == len(set(names)) == 64 and recording.info["sfreq"] == 160
           and set(recording._orig_units.values()) <= {"µV", "uV", "μV"}
           and all(c in names for c in CHANNELS), "Unexpected montage, units or sampling")
    if recording.n_times < 9600:
        return None
    all_channels = recording.get_data(stop=9600, units="uV")
    uv = all_channels[[names.index(c) for c in CHANNELS]]
    ensure(uv.shape == (4, 9600) and np.isfinite(uv).all(), "Unexpected signal dimensions")
    return uv, all_channels.mean(axis=0)


def preprocess(uv, reference):
    return np.array([np.convolve(np.pad(v, 240, mode="reflect"), TAPS, mode="valid")
                     for v in uv-reference])


def extract(uv):
    windows = uv.reshape(4, 30, 320).transpose(1, 0, 2)
    span = np.ptp(windows, axis=-1)
    # Tolerance covers only floating-point conversion of exact EDF calibration endpoints.
    good = ((span >= 1-1e-9) & (span <= 200+1e-9)).all(axis=1)
    kept = int(good.sum())
    if kept < 24:
        return dict(kept=kept)
    freq, psd = periodogram(windows[good], fs=160, window="hann", detrend="constant", axis=-1)
    power = np.stack([psd[..., (freq >= low) & (freq < high)].sum(axis=-1)*.5
                      for low, high in BANDS])
    x = np.log10(np.maximum(np.median(power, axis=1), 1e-12)).ravel()
    # Display only, equal weight per participant. 1 to 30 Hz inclusive.
    curve = np.median(psd, axis=0).mean(axis=0)[2:61]
    return dict(kept=kept, spectral=x, alpha=x[4:8], quality=[kept/30], curve=curve)


def fit_predict(train, test, method):
    x, t = [np.array([r[method] for pair in group for r in pair]) for group in (train, test)]
    mean, sd = x.mean(axis=0), x.std(axis=0)
    sd[sd < 1e-10] = 1.
    z = (x-mean)/sd
    y = np.tile([-1., 1.], len(train))
    weights = np.linalg.solve(z.T @ z + 10*np.eye(z.shape[1]), z.T @ y)
    return (((t-mean)/sd) @ weights >= 0).astype(int).reshape(-1, 2)


def summarize(predictions):
    n = len(predictions)
    counts = (predictions == [0, 1]).sum(axis=1)
    distribution = np.bincount(counts, minlength=3)
    neither, one, both = map(int, distribution)
    informative = both+neither
    p = binomtest(both, informative, .5).pvalue if informative else 1.
    rng = np.random.default_rng(4148)
    means = rng.choice(counts/2, size=(10000, n)).mean(axis=1)
    return dict(balancedAccuracy=float(counts.mean()/2),
                bootstrap95=np.quantile(means, [.025, .975]).tolist(),
                pairedP=float(p), both=both, one=one, neither=neither,
                confusion=[np.bincount(col, minlength=2).tolist() for col in predictions.T])


def evaluate(train, test):
    ensure(len(train) >= 30 and len(test) >= 20, "Insufficient eligible pairs")
    models = {m: summarize(fit_predict(train, test, m)) for m in ("spectral", "alpha", "quality")}
    delta = np.array([np.mean(b["alpha"]-a["alpha"]) for a,b in test])
    curves = [np.mean([p[i]["curve"] for p in test], axis=0).tolist() for i in (0, 1)]
    return dict(models=models, train=len(train), test=len(test), curves=curves,
                alphaChangeDB=float(10*delta.mean()), alphaIncreased=int(np.sum(delta > 0)))


def run(root):
    root = private(root)
    checks = inventory(verified(root/INDEX, PIN))
    train, test, seen = [], [], set()
    original = dict(train=0, test=0)
    size = rejected = short = windows = 0
    for sub in SUBJECTS:
        pair, raw_kept = [], []
        for run_id in ("01", "02"):
            name = sub+"R"+run_id+".edf"
            raw = verified(root/name, checks[name])
            size += len(raw)
            signal = read(raw)
            if signal is None:
                pair.append(None)
                continue
            uv, reference = signal
            digest = sha256(uv.tobytes()).digest()
            ensure(digest not in seen, "Duplicate selected signals")
            seen.add(digest)
            raw_kept.append(extract(uv)["kept"])
            pair.append(extract(preprocess(uv, reference)))
        if len(raw_kept) == 2 and min(raw_kept) >= 24:
            original["train" if sub in TRAIN else "test"] += 1
        if None in pair:
            short += 1
        elif any(r["kept"] < 24 for r in pair):
            rejected += 1
        else:
            windows += sum(r["kept"] for r in pair)
            (train if sub in TRAIN else test).append(pair)
    return dict(schema="cerbro-eegmmidb-exploratory-v1", protocol=PROTOCOL,
                original=original, amendment=AMENDMENT, status="exploratory",
                attribution="Gerwin Schalk, EEG Motor Movement/Imagery Dataset v1.0.0 (2009), PhysioNet",
                doi="10.13026/C28G6P", license="ODC-By-1.0",
                licenseUrl="https://physionet.org/content/eegmmidb/view-license/1.0.0/",
                limitations="Original screen failed. Preprocessing selected after cohort QC. Fixed run order. Single cohort. No diagnosis or independent-site validation.",
                indexSha256=PIN, files=len(checks), bytes=size, shortPairs=short, rejectedPairs=rejected,
                windows=windows, versions=dict(mne=mne.__version__, numpy=np.__version__, scipy=scipy.__version__),
                scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(), **evaluate(train, test))


if __name__ == "__main__":
    try:
        print(json.dumps(run(Path(sys.argv[1])), allow_nan=False, sort_keys=True, indent=2))
    except (OSError, ValueError, RuntimeError, KeyError, IndexError):
        sys.exit("Stopped before releasing results. Verify all baseline pairs, source digests and EDF metadata.")
