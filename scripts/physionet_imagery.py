"""Fixed, aggregate-only EEGMMIDB unilateral imagery analysis. Offline."""
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
import tempfile

import mne
import numpy as np
import scipy
from scipy.signal import periodogram

import physionet_controls
from physionet_fetch import INDEX, PIN, inventory, private, verified, ensure
from physionet_baseline import TRAIN, SUBJECTS

PROTOCOL = "9aabb1f5ab3c676ce73a0f6f459f330a7ced7f14"
CHANNELS = ("C3", "FC3", "CP3", "C1", "C5", "C4", "FC4", "CP4", "C2", "C6")
RUNS = (4, 8, 12)
BANDS = ((8, 13), (13, 20), (20, 30))


def clock_valid(raw):
    if raw[192:197] != b"EDF+C" or int(raw[252:256]) != 65 or float(raw[244:252]) != 1:
        return False
    size, count = int(raw[184:192]), int(raw[236:244])
    if size != 256*66 or count < 1 or raw[1280:1296].strip() != b"EDF Annotations":
        return False
    sizes = [int(raw[i:i+8]) for i in range(256+216*65, 256+224*65, 8)]
    stride = sum(sizes)*2
    if sizes[:-1] != [160]*64 or len(raw) != size+count*stride:
        return False
    for i in range(count):
        pos = size+i*stride+64*320
        clock = re.match(rb"([+-][0-9]+(?:\.[0-9]+)?)\x14\x14\x00", raw[pos:pos+32])
        if not clock or float(clock[1]) != i:
            return False
    return True


def read(raw):
    if not clock_valid(raw):
        return None
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder)/"verified.edf"
        path.write_bytes(raw)
        recording = mne.io.read_raw_edf(path, preload=True, verbose="ERROR")
    names = [s.upper().rstrip(".") for s in recording.ch_names]
    if (len(names) != len(set(names)) or len(names) != 64 or recording.info["sfreq"] != 160
            or not set(recording._orig_units.values()) <= {"µV", "μV", "uV"}
            or not set(CHANNELS) <= set(names)):
        return None
    x = recording.get_data(picks=[names.index(c) for c in CHANNELS], units="uV")
    ensure(np.isfinite(x).all(), "Invalid waveform")
    local = np.stack([x[i] - np.mean(x[i+1:i+5], axis=0) for i in (0, 5)])
    events = [(int(np.floor(t*160+.5)), int(np.floor(d*160+.5)), str(code))
              for t, d, code in zip(recording.annotations.onset, recording.annotations.duration,
                                    recording.annotations.description)]
    if not events or any(c not in ("T0","T1","T2") or d < 0 for _,d,c in events):
        return None
    return local, events


def contrast(samples):
    f, psd = periodogram(samples, fs=160, window="hann", detrend="constant", axis=-1)
    power = np.array([psd[:, (f >= a) & (f < b)].sum(axis=1)*.5 for a,b in BANDS])
    log = np.log10(np.maximum(1e-12,power))
    return log[:,0]-log[:,1]


def trials(local, events, run, audit):
    rows = []
    previous, ordinal = 0, 0
    for i,(at,duration,code) in enumerate(events):
        if code == "T0":
            continue
        audit["cues"] += 1
        ordinal += 1
        label = -1 if code == "T1" else 1
        sequence = [previous, ordinal]
        previous = label
        lo, hi = at-360, at+440
        if (not i or events[i-1][2] != "T0" or events[i-1][0] > lo+1
                or sum(events[i-1][:2]) < at-41 or sum(events[i-1][:2]) > at+1
                or duration < 439 or lo < 0 or hi > local.shape[1]
                or (i+1 < len(events) and events[i+1][0] < hi-1)):
            audit["timing"] += 1
            continue
        pre, post = local[:,lo:at-40], local[:,at+120:hi]
        span = np.ptp(np.stack([pre,post]),axis=-1)
        if not ((span >= 1-1e-9) & (span <= 300+1e-9)).all():
            audit["amplitude"] += 1
            continue
        rows.append(dict(label=label,run=run,sequence=sequence,pre=contrast(pre),post=contrast(post)))
    return rows


def eligible(rows):
    counts = Counter((r["run"],r["label"]) for r in rows)
    return all(counts[run,label] >= 3 for run in RUNS for label in (-1,1))


def fit(train, method):
    x = np.stack([r[method] for r in train]).astype(float)
    y = np.array([r["label"] for r in train])
    center, scale = x.mean(axis=0), x.std(axis=0)
    scale[scale < 1e-10] = 1.
    z = (x-center)/scale
    w = np.linalg.solve(z.T@z + 10*np.eye(z.shape[1]), z.T@(y-y.mean()))
    def predict(rows):
        t = np.stack([r[method] for r in rows])
        scores = ((t-center)/scale)@w + y.mean()
        ensure(np.isfinite(scores).all(), "Non-finite prediction")
        return np.where(scores >= 0, 1, -1)
    return predict


def matrix(rows, predictions):
    y = np.array([r["label"] for r in rows])
    counts = np.array([[np.sum((y == i) & (predictions == j)) for j in (-1,1)] for i in (-1,1)])
    ensure(np.all(counts.sum(axis=1) > 0), "Missing test class")
    return counts


def balanced(counts):
    return np.mean(np.diag(counts)/counts.sum(axis=1))


def interval(values, draws):
    return np.quantile(values[draws].mean(axis=1), [.025,.975]).tolist()


def compare(matrices):
    scores = {k:np.array([balanced(m) for m in group]) for k,group in matrices.items()}
    n = len(scores["post"])
    draws = np.random.default_rng(412).integers(0,n,size=(10000,n))
    models = {}
    for name,v in scores.items():
        models[name] = dict(confusion=np.sum(matrices[name],axis=0).tolist(),
                            balancedAccuracy=float(v.mean()),bootstrap95=interval(v,draws),
                            above=int((v > .5+1e-12).sum()), below=int((v < .5-1e-12).sum()),
                            tied=int((np.abs(v-.5) <= 1e-12).sum()))
    differences = {}
    for key,a,b in [("timing","post","pre"),("order","post","sequence"),("personalization","personal","frozen")]:
        d = scores[a]-scores[b]
        differences[key] = dict(change=float(d.mean()),bootstrap95=interval(d,draws))
    centered = scores["post"]-.5
    signs = np.random.default_rng(413).choice([-1.,1.],size=(99999,n))
    tail = np.sum(np.abs(signs@centered/n) >= abs(centered.mean())-1e-12)
    return dict(models=models, differences=differences, signFlipP=float((1+tail)/100000))


def evaluate(train, test):
    ensure(len(train) >= 30 and len(test) >= 20, "Insufficient eligible participants")
    training = [r for person in train for r in person]
    models = {k:fit(training,k) for k in ("post","pre","sequence")}
    results = {name:[] for name in [*models,"frozen","personal"]}
    for person in test:
        for name,predict in models.items():
            results[name].append(matrix(person,predict(person)))
        calibration = [r for r in person if r["run"] in (4,8)]
        final = [r for r in person if r["run"] == 12]
        results["frozen"].append(matrix(final,models["post"](final)))
        results["personal"].append(matrix(final,fit(calibration,"post")(final)))
    power = {k:[np.mean([np.mean([r[k] for r in p if r["label"]==label],axis=0)
                         for p in test],axis=0).tolist() for label in (-1,1)] for k in ("pre","post")}
    return dict(train=len(train),test=len(test),trainTrials=len(training),testTrials=sum(map(len,test)),
                power=power, exploratory=physionet_controls.diagnose(training,test,models), **compare(results))


def analyze(root):
    root = private(root)
    checks = inventory(verified(root/INDEX,PIN), imagery=True)
    audit = Counter(dict.fromkeys(["bytes","cues","timing","amplitude","invalidRuns","excluded","excludedTrials"],0))
    train, test, seen = [], [], set()
    for sub in SUBJECTS:
        rows = []
        for run in RUNS:
            name = f"{sub}R{run:02}.edf"
            data = verified(root/name,checks[name])
            audit["bytes"] += len(data)
            item = read(data)
            if item is None:
                audit["invalidRuns"] += 1
                continue
            local, events = item
            key = sha256(local.tobytes()).digest()
            ensure(key not in seen, "Repeated local signal")
            seen.add(key)
            rows.extend(trials(local,events,run,audit))
        if eligible(rows):
            (train if sub in TRAIN else test).append(rows)
        else:
            audit["excluded"] += 1
            audit["excludedTrials"] += len(rows)
    return dict(schema="cerbro-motor-imagery-v1",protocol=PROTOCOL,indexSha256=PIN,
                files=len(checks),audit=dict(audit),scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                controlsSha256=sha256(Path(physionet_controls.__file__).read_bytes()).hexdigest(),
                versions=dict(numpy=np.__version__,scipy=scipy.__version__,mne=mne.__version__),
                attribution="Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet",
                doi="10.13026/C28G6P",license="ODC-By-1.0",
                licenseUrl="https://physionet.org/content/eegmmidb/view-license/1.0.0/",
                limitations="Cue direction and imagery coincide. Single cohort. No clinical or device validation.",
                **evaluate(train,test))


if __name__ == "__main__":
    try:
        print(json.dumps(analyze(Path(sys.argv[1])), sort_keys=True, indent=2, allow_nan=False))
    except (OSError, ValueError, RuntimeError, KeyError, IndexError):
        sys.exit("Analysis stopped. Check private files, release checksums, events and cohort requirements.")
