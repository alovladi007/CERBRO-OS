"""Offline, aggregate-only analysis of cross-session calibration in BNCI 004-2014."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

import numpy as np

from graz_b_input import LOCK, checkpoint, manifest, private, ensure

PROTOCOL = "c8413b66a72a07ecb5fefeb396aa6a8eef1b34d8"
PLANS = ("screen", "add20", "add40", "add80", "all", "feedback")
BANDS = ("full", "low", "middle", "high")
DRAWS = 20_000


def read(root):
    index = manifest()
    people, audit, size = [], [Counter() for _ in range(5)], 0
    for i in range(1, 10):
        sessions = []
        for part in "TE":
            name = f"B0{i}{part}.mat"
            entry = checkpoint(root, name, index[name], None)
            size += entry["size"]
            for block in entry["sessions"]:
                record = block["audit"].copy()
                ensure(record.pop("session") == len(sessions)+1 and record["retained"] == len(block["rows"]),
                       "Unexpected session order or length")
                audit[len(sessions)].update(record)
                sessions.append(block["rows"])
        ensure(len(sessions) == 5, "Incomplete participant")
        people.append(sessions)
    return people, audit, size


def plans(sessions):
    first, second, third = sessions[:3]
    screening = first+second
    return [screening, *(screening+third[:k] for k in (20, 40, 80)), screening+third, third]


def design(rows, window, band):
    x = np.asarray([r[window] for r in rows], dtype=float)
    ensure(x.shape == (len(rows), 3, 3) and np.isfinite(x).all(), "Invalid powers")
    return x.reshape(len(rows), -1) if not band else x[:, band-1]


def labels(rows):
    y = np.asarray([r[0] for r in rows])
    ensure(set(y) == {-1, 1}, "Two classes required")
    return y


def predict(x, y, test):
    mean, scale = x.mean(axis=0), x.std(axis=0)
    scale[scale < 1e-10] = 1
    z, held = (x-mean)/scale, (test-mean)/scale
    eye = np.eye(x.shape[1])
    w = np.linalg.solve(z.T@z+10*eye, z.T@(y-y.mean()))
    scores = held@w+y.mean()
    aug = np.column_stack([np.ones(len(x)), z])
    penalty = np.column_stack([np.zeros(len(eye)), np.sqrt(10)*eye])
    ref = np.linalg.lstsq(np.vstack([aug, penalty]), np.r_[y, np.zeros(len(eye))], rcond=None)[0]
    other = ref[0]+held@ref[1:]
    ensure(np.isfinite(scores).all() and np.allclose(scores, other, atol=1e-10, rtol=1e-12)
           and np.array_equal(scores >= 0, other >= 0), "Solver disagreement")
    return np.where(scores >= 0, 1, -1)


def paired(y, baseline, model):
    # For each class count both correct, gained, lost and both wrong.
    code = 4*(y == 1) + (baseline != y).astype(int) + 2*(model != y)
    return np.bincount(code, minlength=8).reshape(2, 4)


def summarize(cells, draws):
    support = cells.sum(axis=2)
    ensure((support > 0).all(), "Missing class")
    score = ((cells[:, :, 0]+cells[:, :, 1])/support).mean(axis=1)
    delta = ((cells[:, :, 1]-cells[:, :, 2])/support).mean(axis=1)
    loo = (delta.sum()-delta)/(len(delta)-1)
    def interval(v):
        return np.quantile(v[draws].mean(axis=1), [.025, .975]).tolist()
    return dict(score=float(score.mean()), ci=interval(score), change=float(delta.mean()),
                paired95=interval(delta), omitOne=[float(loo.min()), float(loo.max())],
                improved=int((delta > 1e-12).sum()), declined=int((delta < -1e-12).sum()),
                cells=cells.sum(axis=0).tolist())


def analysis(people, window, band, draws):
    by_session = []
    for sessions in people:
        held = sessions[3]+sessions[4]
        y, x = labels(held), design(held, window, band)
        predictions = [predict(design(rows, window, band), labels(rows), x) for rows in plans(sessions)]
        split = len(sessions[3])
        by_session.append([[paired(y[s], predictions[0][s], p[s]) for p in predictions]
                           for s in (slice(None, split), slice(split, None))])
    first, last = np.asarray(by_session).transpose(1, 2, 0, 3, 4)
    return {key: {plan: summarize(cells, draws) for plan, cells in zip(PLANS, runs)}
            for key, runs in (("both", first+last), ("four", first), ("five", last))}


def report(root):
    people, audit, size = read(private(root))
    draws = np.random.default_rng(42014).integers(len(people), size=(DRAWS, len(people)))
    fits = len(people)*len(BANDS)*2*len(PLANS)
    training = dict(zip(PLANS, map(sum, zip(*[list(map(len, plans(p))) for p in people]))))
    results = {key: {band: analysis(people, window, i, draws) for i, band in enumerate(BANDS)}
               for window, key in [(1, "pre"), (2, "post")]}
    return dict(schema="cerbro-graz-b-v1", protocol=PROTOCOL, dataset="BNCI 004-2014",
                attribution="Leeb et al., Graz University of Technology, BCI Competition IV dataset 2b",
                source="https://bnci-horizon-2020.eu/database/data-sets",
                license="CC BY-ND 4.0 (source data)", licenseUrl="https://creativecommons.org/licenses/by-nd/4.0/",
                limitations="Exploratory, nine participants. Feedback, training size and session order are confounded.",
                files=18, participants=len(people), sessions=45, bytes=size, fits=fits, draws=DRAWS,
                manifestSha256=sha256(LOCK.read_bytes()).hexdigest(), screening=audit,
                training=training, totals={k: sum(a[k] for a in audit) for k in audit[0]}, results=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    print(json.dumps(report(parser.parse_args().root), allow_nan=False, separators=(",", ":")))
