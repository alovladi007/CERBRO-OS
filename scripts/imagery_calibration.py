"""Offline EEGMMIDB development calibration. Release group counts and contrasts only."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

if __name__ == "__main__":
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                 "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[name] = "1"

import numpy as np
from scipy import signal

import eeg_reliability as edf
import eeg_training_cache as cache
import eeg_transfer as transfer
from eeg_transfer import baseline, mi
from physionet_fetch import PIN, INDEX, ensure, inventory, private, verified

PROTOCOL = "157767f0ba8fe38268f08cc6ac0e2bd8564a753d"
ROOT = Path(__file__).resolve().parents[1]
LOCK = {
    "docs/IMAGERY-CALIBRATION-PLAN.md": "a91b7b43215073a20ea0f84897bf99ed4b6c7cbada1290351a9968841d7177b3",
    "scripts/eeg_transfer.py": "ed8c060705a9939ccccaeb73622ddaf3ca6fe71eab854552589a550ef9ce28e6",
    "scripts/physionet_baseline.py": "a2a4ced47dc2dde72cdf8aecbeb6c0f64b5365834c44eda82525df5245934d91",
    "scripts/physionet_imagery.py": "a1666f0ef2f338e72ef9fe92754f5cca7f2cc663dbc9adb5b70e8201d54b48c7",
    "scripts/eeg_training_cache.py": "24f7837e6b67b9bd502f9893efff157de92093ab72afe4b4162aabc52a212fb1",
    "scripts/eeg_reliability.py": "e3e89fe3118830175249e9ce4828dfe51524df4a6251ade1b6b81d5357bfc5aa",
}
ANTERIOR = ("FP1", "AF7", "AF3", "F7", "F3", "FP2", "AF8", "AF4", "F8", "F4")
CONDITIONS = ("post", "pre", "anterior")
SHUFFLES, SHUFFLE_SEED = 32, 88121
DRAWS, BOOT_SEED = 10000, 88122


def development():
    """No held-out recording path may enter the extraction loop."""
    order = sorted((f"S{i:03}" for i in range(1, 110)),
                   key=lambda s: sha256(("cerbro-eegmmidb-v1|" + s).encode("ascii")).digest())[:64]
    ensure(order == sorted(baseline.TRAIN, key=baseline.rank) and mi.RUNS == (4, 8, 12),
           "Unexpected development split")
    return order


def pin_rows(path):
    """Release the large memory map before reading the first EDF."""
    pinned = cache.load(path, mapped=True)
    return [(int(person), 1 if label else -1, sha256(pre).digest(), sha256(post).digest())
            for person, label, pre, post in zip(pinned["ids"], pinned["y"], pinned["pre"], pinned["post"])]


def spatial(window):
    """Verify the original trace-normalized Fourier covariances using an explicit real design."""
    contrast, covariance = transfer.features(window)
    size = window.shape[1]
    ensure(size == 320 and np.isfinite(covariance).all(), "Invalid spectral window")
    centered = signal.detrend(window - window.mean(axis=0), type="constant", axis=-1)
    weighted = centered * np.hanning(size + 1)[:-1]
    spectrum = np.fft.fft(weighted, axis=-1)
    for b, (lo, hi) in enumerate(mi.BANDS):
        values = spectrum[:, lo*2:hi*2]
        design = np.column_stack((values.real, values.imag))
        scale = np.sum(design**2)
        ensure(scale > 0 and np.allclose(covariance[b], design @ design.T / scale, atol=1e-12, rtol=0),
               "Spectral check failed")
    return contrast, covariance


def collect(raw, run, audit):
    parsed = edf.parse(raw)
    ensure(set(ANTERIOR) <= set(parsed.names) and set(mi.CHANNELS).isdisjoint(ANTERIOR),
           "Invalid central or anterior montage")
    recording = mi.read(raw)
    if recording is None:
        audit["invalidRecordings"] += 1
        return []
    ensure(parsed.rate == 160 and parsed.clock_ok, "EDF header mismatch")
    local, events = recording
    picks = [parsed.names.index(name) for name in (*mi.CHANNELS, *ANTERIOR)]
    # EDF counts are in microvolts. Match the original reader's round trip via SI units.
    channels = parsed.digital[:, picks].transpose(1, 0, 2).reshape(20, -1) * 1e-6 * 1e6
    ensure(np.array_equal(transfer.local(channels[:10]), local), "EDF montage mismatch")
    onsets = [at for at, _, code in events if code != "T0"]
    rows = mi.trials(local, events, run, audit)
    for row in rows:
        at = onsets[row["sequence"][1] - 1]
        for key, start in (("pre", at - 360), ("post", at + 120)):
            window = channels[:10, start:start + 320]
            contrast, covariance = spatial(window)
            ensure(np.allclose(contrast, row[key], rtol=0, atol=1e-9), "Local power drift")
            row[key + "Digest"] = sha256(cache.normalize(window)).digest()
            row[key] = covariance
        row["anterior"] = spatial(channels[10:, at + 120:at + 440])[1]
    return rows


def extract(root, training):
    ensure(all(sha256((ROOT / path).read_bytes()).hexdigest() == digest for path, digest in LOCK.items()),
           "Frozen source mismatch")
    root = private(root)
    checks = inventory(verified(root / INDEX, PIN), imagery=True)
    pinned = pin_rows(training)
    audit = Counter(candidates=64, screened=0, invalidRecordings=0, cues=0, timing=0, amplitude=0,
                    droppedWithPerson=0)
    rows, seen = [], set()
    eligible = 0
    for subject in development():
        group = []
        for run in mi.RUNS:
            name = f"{subject}R{run:02}.edf"
            ensure(checks[name] not in seen, "Duplicate recording")
            seen.add(checks[name])
            group.extend(collect(verified(root / name, checks[name]), run, audit))
            audit["screened"] += 1
        if not mi.eligible(group):
            audit["droppedWithPerson"] += len(group)
            continue
        for row in group:
            ensure(len(rows) < len(pinned) and pinned[len(rows)] == (
                eligible, row["label"], row["preDigest"], row["postDigest"]), "Development tensor drift")
            row["person"] = eligible
            rows.append(row)
        eligible += 1
    ensure(len(seen) == 192 and (eligible, len(rows)) == (60, 2692) and
           audit["cues"] == sum(audit[k] for k in ("timing", "amplitude", "droppedWithPerson")) + len(rows),
           "Incomplete development cohort")
    audit.update(eligible=eligible, keptRecordings=3 * eligible, retained=len(rows))
    return {k: np.asarray([row[k] for row in rows]) for k in ("person", "run", "label", *CONDITIONS)}, dict(audit)


def split(rows):
    user, run, y = (rows[key] for key in ("person", "run", "label"))
    ensure(user.shape == run.shape == y.shape == (2692,) and np.isin(user, range(60)).all() and
           np.isin(run, mi.RUNS).all() and np.isin(y, (-1, 1)).all() and (np.diff(user) >= 0).all(),
           "Bad trial grouping")
    totals = Counter(zip(user, run, y))
    ensure(all(totals[i, r, label] >= 3 for i in range(60) for r in mi.RUNS for label in (-1, 1)),
           "Missing run or class")
    donors = (user % 3 == 0) & (run != 12)
    testing = (user % 3 != 0) & (run == 12)
    personal = []
    for i in range(60):
        if i % 3:
            short = (user == i) & (run == 4)
            long = (user == i) & (run != 12)
            ensure(not ((short | long) & (donors | testing)).any() and not (short & ~long).any(),
                   "Calibration leakage")
            personal.append((short, long, (user == i) & testing))
    ensure(len(personal) == 40 and len(set(user[donors])) == 20 and not set(user[donors]) & set(user[testing]),
           "Unexpected calibration split")
    return donors, testing, personal


def duplicate_basis(x, y):
    """Solve the two class comparison again via explicit whitening and a symmetric eigensolve."""
    left, right = [.9 * x[y == side].mean(axis=0) + .01 * np.eye(10) for side in (-1, 1)]
    a = np.linalg.cholesky(left + right)
    inv = np.linalg.solve(a, np.broadcast_to(np.eye(10), a.shape))
    w, v = np.linalg.eigh(inv @ left @ inv.transpose(0, 2, 1))
    cols = [0, 1, -2, -1]
    basis = inv.transpose(0, 2, 1) @ v[:, :, cols]
    ensure(np.allclose(left @ basis, ((left + right) @ basis) * w[:, None, cols], rtol=0, atol=1e-10),
           "Spatial decomposition disagreement")
    return basis


def scores(train, labels, test):
    """Two independent numerical solutions using only calibration examples for every fitted parameter."""
    ensure(train.shape == (len(labels), 3, 10, 10) and test.shape == (len(test), 3, 10, 10)
           and set(labels) == {-1, 1} and len(test) > 0 and all(
               np.isfinite(x).all() and np.allclose(x, x.transpose(0, 1, 3, 2), atol=1e-12, rtol=0) and
               np.allclose(np.trace(x, axis1=2, axis2=3), 1., atol=1e-12, rtol=0)
               for x in (train, test)), "Invalid spectral design")
    basis = transfer.filters(train, labels)
    z, held = transfer.project(train, basis), transfer.project(test, basis)
    center, scale = z.mean(axis=0), z.std(axis=0)
    scale[scale < 1e-10] = 1
    design = (z - center) / scale
    offsets = labels.mean()
    coefficients = np.linalg.solve(design.T @ design + 10 * np.eye(12), design.T @ (labels - offsets))
    primary = (held - center) / scale @ coefficients + offsets

    alternate = duplicate_basis(train, labels)
    def project(values):
        power = np.einsum("bik,nbij,bjk->nbk", alternate, values, alternate)
        return np.log10(np.maximum(power, 1e-12)).reshape(len(values), 12)
    a, b = project(train), project(test)
    ensure(np.allclose(a, z, atol=1e-8, rtol=0) and np.allclose(b, held, atol=1e-8, rtol=0),
           "Inconsistent spatial features")
    mu = a.mean(axis=0)
    sd = np.linalg.norm(a - mu, axis=0) / np.sqrt(len(a))
    sd[sd < 1e-10] = 1
    x = np.column_stack((np.ones(len(a)), (a - mu) / sd))
    penalty = np.sqrt(10) * np.eye(13)[1:]
    weights = np.linalg.lstsq(np.vstack((x, penalty)), np.r_[labels, np.zeros(12)], rcond=None)[0]
    secondary = np.column_stack((np.ones(len(b)), (b - mu) / sd)) @ weights
    return checked(np.column_stack([primary, secondary]))


def checked(raw):
    ensure(raw.ndim == 2 and raw.shape[1] == 2 and np.isfinite(raw).all() and
           np.allclose(raw[:, 0], raw[:, 1], atol=1e-8, rtol=0) and
           np.array_equal(raw[:, 0] >= 0, raw[:, 1] >= 0), "Prediction disagreement")
    return raw


def blend(donor, personal):
    ensure(donor.shape == personal.shape, "Unpaired predictions")
    return checked((checked(donor) + checked(personal)) * .5)


def predict(rows):
    donors, test, groups = split(rows)
    y, user = rows["label"], rows["person"]
    result = {}
    rng = np.random.default_rng(SHUFFLE_SEED)
    shifted = []
    for condition in CONDITIONS:
        x = rows[condition]
        total = scores(x[donors], y[donors], x[test])
        short, long, shuffled = [], [], []
        for one, two, held in groups:
            short.append(scores(x[one], y[one], x[held]))
            if condition == "post":
                long.append(scores(x[two], y[two], x[held]))
                shuffled.append(np.stack([scores(x[one], rng.permutation(y[one]), x[held])
                                          for _ in range(SHUFFLES)]))
        brief = np.concatenate(short)
        ensure(np.array_equal(np.concatenate([np.flatnonzero(held) for _, _, held in groups]),
                              np.flatnonzero(test)), "Inconsistent test order")
        result[condition] = dict(donor=total, personal=brief, blend=blend(total, brief))
        if condition == "post":
            longer = np.concatenate(long)
            result[condition].update(personalTwo=longer, blendTwo=blend(total, longer))
            permutations = np.concatenate(shuffled, axis=1)
            result["shuffled"] = [dict(personal=a, blend=blend(total, a)) for a in permutations]
            for omit in range(0, 60, 3):
                take = donors & (user != omit)
                ensure(len(set(user[take])) == 19, "Donor omission failed")
                other = scores(x[take], y[take], x[test])
                shifted.append(blend(other, brief))
    return result, shifted, y[test], user[test]


def accuracy_table(y, person, scores_pair):
    """One confusion matrix per target. Confirm each recall against direct trial masks."""
    side = np.where(checked(scores_pair)[:, 0] >= 0, 1, -1)
    ensure(y.shape == side.shape == person.shape and np.isin(y, (-1, 1)).all() and
           np.array_equal(np.unique(person), [i for i in range(60) if i % 3]), "Wrong target cohort")
    ordinal = np.searchsorted(np.unique(person), person)
    counts = np.zeros((40, 2, 2), dtype=np.int64)
    np.add.at(counts, (ordinal, (y == 1).astype(int), (side == 1).astype(int)), 1)
    ensure(np.all(counts.sum(axis=-1) >= 3), "Incomplete test support")
    balanced = transfer.accuracy(counts)
    correct = side == y
    direct = [np.bincount(ordinal[y == c], weights=correct[y == c], minlength=40) /
              np.bincount(ordinal[y == c], minlength=40) for c in (-1, 1)]
    ensure(np.allclose(balanced, np.mean(direct, axis=0), atol=1e-14, rtol=0),
           "Participant balancing mismatch")
    return balanced, counts.sum(axis=0), correct


def intervals(x, draws):
    ensure(x.shape == (40,) and np.isfinite(x).all() and (np.abs(x) <= 1).all() and
           draws.shape == (DRAWS, 40) and draws.dtype.kind in "iu" and
           ((draws >= 0) & (draws < 40)).all(), "Invalid target bootstrap")
    direct = x[draws].mean(axis=1)
    offsets = np.arange(len(draws))[:, None] * 40
    weights = np.bincount((offsets + draws).ravel(), minlength=draws.size).reshape(draws.shape)
    ensure(np.allclose(direct, weights @ x / 40, atol=1e-14, rtol=0), "Bootstrap disagreement")
    return dict(value=float(x.mean()), bootstrap95=np.quantile(direct, [.025, .975]).tolist())


def signs(x):
    return dict(improved=int((x > 1e-12).sum()), tied=int((np.abs(x) <= 1e-12).sum()),
                declined=int((x < -1e-12).sum()))


def outcomes(y, people, fits, omissions):
    draws = np.random.default_rng(BOOT_SEED).integers(0, 40, size=(DRAWS, 40))
    metrics = {scope: {k: accuracy_table(y, people, v) for k, v in fits[scope].items()}
               for scope in CONDITIONS}
    ensure(len(fits["shuffled"]) == SHUFFLES and len(omissions) == 20, "Control replication missing")
    metrics["shuffled"] = {}
    for key in ("personal", "blend"):
        values, matrices, hits = zip(*(accuracy_table(y, people, row[key]) for row in fits["shuffled"]))
        metrics["shuffled"][key] = (np.mean(values, axis=0), np.sum(matrices, axis=0), np.stack(hits))

    def model(summary):
        values, matrix, hits = summary
        expected = np.array([(y == c).sum() for c in (-1, 1)]) * (len(hits) if hits.ndim == 2 else 1)
        ensure(np.array_equal(matrix.sum(axis=1), expected) and np.trace(matrix) == hits.sum(),
               "Class support mismatch")
        return dict(**intervals(values, draws), confusion=matrix.tolist(), relativeToHalf=signs(values - .5))

    def compare(one, other):
        x, a, right = one
        z, b, previous = other
        ensure(right.shape[-1] == previous.shape[-1] == len(y), "Unpaired trials")
        gains = right & ~previous
        losses = ~right & previous
        times = gains.size // len(y)
        net = a.diagonal() * (gains.size // right.size) - b.diagonal() * (gains.size // previous.size)
        corrected = [int(gains[..., y == c].sum()) for c in (-1, 1)]
        lost = [int(losses[..., y == c].sum()) for c in (-1, 1)]
        ensure(np.array_equal(net, np.subtract(corrected, lost)), "Paired correction mismatch")
        return dict(**intervals(x - z, draws), **signs(x - z), corrected=corrected, lost=lost, repeats=times)

    contrasts = {}
    for scope in CONDITIONS:
        group = metrics[scope]
        cases = [("blend", "personal"), ("blend", "donor"), ("personal", "donor")]
        if scope == "post":
            cases.extend([("blendTwo", "personalTwo"), ("blendTwo", "donor"), ("personalTwo", "donor"),
                          ("blendTwo", "blend"), ("personalTwo", "personal"), ("blend", "personalTwo")])
        contrasts[scope] = {f"{a}-{b}": compare(group[a], group[b]) for a, b in cases}
    contrasts["realMinusShuffled"] = {k: compare(metrics["post"][k], metrics["shuffled"][k])
                                       for k in metrics["shuffled"]}
    models = {scope: {k: model(v) for k, v in records.items()} for scope, records in metrics.items()}
    delta = [float(np.mean(accuracy_table(y, people, v)[0] - metrics["post"]["personal"][0]))
             for v in omissions]
    return dict(models=models, contrasts=contrasts,
                omitDonor=dict(count=len(delta), minimum=min(delta), maximum=max(delta)))


def counts(rows):
    people, runs, y = rows["person"], rows["run"], rows["label"]
    return {role: {str(r): [int(np.count_nonzero(mask & (runs == r) & (y == c))) for c in (-1, 1)]
                   for r in mi.RUNS} for role, mask in (("donor", people % 3 == 0), ("target", people % 3 != 0))}


def run(root, training):
    rows, audit = extract(root, training)
    fits, omissions, y, people = predict(rows)
    return dict(schema="cerebro-imagery-calibration-v1", protocol=PROTOCOL, index=PIN, tensors=cache.PIN,
                source="Schalk G (2009), EEG Motor Movement/Imagery Dataset 1.0.0, PhysioNet.",
                doi="10.13026/C28G6P", license="ODC-By 1.0", acquisition=audit, support=counts(rows),
                donors=20, targets=40, testTrials=len(y), order=["left", "right"],
                permutations=dict(count=SHUFFLES, seed=SHUFFLE_SEED, unit="target run 04"),
                bootstrap=dict(draws=DRAWS, seed=BOOT_SEED, unit="target person"),
                limits="Development-only repeated runs. Conditional on donors and eligibility. "
                       "Anterior EEG is no direct measure of gaze. The task labels indicate instructed side.",
                **outcomes(y, people, fits, omissions))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("recordings", type=Path)
    parser.add_argument("development_cache", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.recordings, args.development_cache), sort_keys=True, indent=2, allow_nan=False))
    except Exception:
        sys.exit("No report. Check the frozen scripts, development inputs, pairing and numerical agreement.")
