"""Paired execution versus imagery transfer. Offline, aggregate output only."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path

import numpy as np
from scipy.linalg import lstsq

import eeg_transfer as eeg
from motor_release import TASKS, load, release, source, version
from physionet_fetch import ensure, private

PROTOCOL = "a17784d6a37c86b5b7e479d75c0190509d58ffeb"
DRAWS = 10_000
MODELS = {"post": ("spatial",), "pre": ("earlySpatial",), "history": ("sequence",),
          "control": ("sequence", "earlySpatial"), "combined": ("sequence", "earlySpatial", "spatial")}
COMPARISONS = {"timing": ("pre", "post"), "order": ("history", "post"),
               "increment": ("control", "combined")}


def eligible(rows, runs):
    counts = Counter((row["run"], row["label"]) for row in rows)
    return all(counts[run, label] >= 3 for run in runs for label in (-1, 1))


def cohort(root, checks, runs):
    people = {}
    audit = Counter(dict.fromkeys(("files", "bytes", "samples", "invalidRuns", "cues",
                                  "timing", "amplitude", "excludedTrials"), 0))
    for subject in eeg.baseline.SUBJECTS:
        rows = []
        for run in runs:
            name = f"{subject}R{run:02}.edf"
            item = load(root, name, checks[name])
            audit.update(item["audit"])
            ensure(all(row["run"] == run and row["label"] in (-1, 1) for row in item["rows"]),
                   "Wrong task or instruction")
            for row in item["rows"]:
                for key in ("spatial", "earlySpatial"):
                    row[key] = np.asarray(row[key], dtype=float)
                    ensure(row[key].shape == (3, 10, 10) and np.isfinite(row[key]).all(), "Invalid covariance")
            rows.extend(item["rows"])
        if eligible(rows, runs):
            people[subject] = rows
        else:
            audit["excludedTrials"] += len(rows)
    audit["eligible"] = len(people)
    audit["eligibleTrials"] = sum(map(len, people.values()))
    ensure(audit["eligibleTrials"]+audit["excludedTrials"]+audit["timing"]+audit["amplitude"] ==
           audit["cues"], "Trial accounting failed")
    return people, dict(audit)


def split(people, keep):
    train = [p for key, p in people.items() if key in keep and key in eeg.baseline.TRAIN]
    test = [p for key, p in people.items() if key in keep and key not in eeg.baseline.TRAIN]
    ensure(len(train)+len(test) == len(keep) and len(train) >= 30 and len(test) >= 20, "Invalid split")
    return train, test


def original(people):
    train, test = split(people, set(people))
    result = eeg.summarize(eeg.assess(train, test))
    path = Path(__file__).resolve().parents[1]/"web/lib/eeg-transfer-evidence.mjs"
    ref = json.loads(path.read_text().split("export const evidence = ")[1].strip().rstrip(";"))["sourceTest"]
    ensure(len(train) == 60 and sum(map(len, train)) == 2692 and result["participants"] == 43
           and result["trials"] == 1918, "Unmatched original holdout")
    for key, values in ref["models"].items():
        current = result["models"][key]
        ensure(current["confusion"] == values["confusion"] and
               abs(current["balancedAccuracy"] - values["balancedAccuracy"]) < 1e-12,
               "Unmatched original decisions")
    return dict(people=len(test), trials=result["trials"], models=len(ref["models"]))


def whiten(x, y, held):
    """Independent spatial features via triangular whitening and direct quadratic forms."""
    blocks = []
    for b in range(3):
        a, c = [.9*x[y == label, b].mean(axis=0)+.01*np.eye(10) for label in (-1, 1)]
        w = np.linalg.inv(np.linalg.cholesky(a+c))
        basis = (w.T @ np.linalg.eigh(w @ a @ w.T)[1])[:, [0, 1, 8, 9]]
        v = np.einsum("ik,nij,jk->nk", basis, np.concatenate([x[:, b], held[:, b]]), basis)
        blocks.append(np.log10(np.maximum(v, 1e-12)))
    return np.column_stack(blocks)


def design(train, held, y, check=True):
    features, independent = {}, {}
    for key in ("spatial", "earlySpatial", "sequence"):
        x, t = eeg.column(train, key), eeg.column(held, key)
        if key == "sequence":
            features[key] = independent[key] = np.vstack([x, t])
        else:
            basis = eeg.filters(x, y)
            features[key] = eeg.project(np.concatenate([x, t]), basis)
            if check:
                independent[key] = whiten(x, y, t)
    return features, independent


def predict(train, held):
    y = eeg.column(train, "label")
    n = len(y)
    features, independent = design(train, held, y)
    predictions = {}
    for name, keys in MODELS.items():
        z = np.column_stack([features[k] for k in keys])
        predictions[name] = eeg.decode(z[:n], y, z[n:])
        alt = np.column_stack([independent[k] for k in keys])
        center = alt[:n].mean(axis=0)
        scales = alt[:n].std(axis=0)
        scales[scales < 1e-10] = 1.
        augmented = np.column_stack([np.ones(len(alt)), (alt-center)/scales])
        penalty = np.sqrt(10.) * np.eye(augmented.shape[1])[1:]
        weights = lstsq(np.vstack([augmented[:n], penalty]), np.r_[y, np.zeros(len(penalty))],
                        lapack_driver="gelsd")[0]
        scores = augmented[n:] @ weights
        ensure(np.isfinite(scores).all() and np.array_equal(np.where(scores >= 0, 1, -1), predictions[name]),
               "Independent classifier disagreement")
    return predictions


def paired(truth, first, second):
    ensure(truth.shape == first.shape == second.shape and truth.ndim == 1 and
           all(np.isin(v, (-1, 1)).all() for v in (truth, first, second)), "Invalid predictions")
    code = 4*(truth == 1) + 2*(first != truth) + (second != truth)
    # Within instruction, count both correct, second only, first only, both wrong.
    cells = np.bincount(code, minlength=8).reshape(2, 4)[:, [0, 2, 1, 3]]
    direct = np.zeros((2, 4), dtype=int)
    for y, a, b in zip(truth, first, second):
        direct[int(y == 1), int(a != y)+2*int(b != y)] += 1
    ensure(np.array_equal(cells, direct), "Paired counts disagree")
    return cells.tolist()


def estimate(values, draws):
    return dict(mean=float(values.mean()), interval=eeg.mi.interval(values, draws))


def compare(truth, a, b, first, second, draws):
    delta = second-first
    return dict(**estimate(delta, draws), improved=int((delta > 1e-12).sum()),
                declined=int((delta < -1e-12).sum()), cells=paired(truth, a, b))


def evaluate(held, routes, draws):
    truth = eeg.column(held, "label")
    cuts = np.cumsum(list(map(len, held)))[:-1]
    results, scores = {}, {}
    for route, predictions in routes.items():
        models, scores[route] = {}, {}
        for name, pred in predictions.items():
            matrices = np.stack([eeg.mi.matrix(rows, p) for rows, p in zip(held, np.split(pred, cuts))])
            value = scores[route][name] = eeg.accuracy(matrices)
            models[name] = dict(**estimate(value, draws), confusion=matrices.sum(axis=0).tolist())
        contrasts = {k: compare(truth, predictions[a], predictions[b], scores[route][a],
                                scores[route][b], draws) for k, (a, b) in COMPARISONS.items()}
        results[route] = dict(models=models, contrasts=contrasts)
    shift = compare(truth, routes["within"]["post"], routes["cross"]["post"],
                    scores["within"]["post"], scores["cross"]["post"], draws)
    return dict(trials=len(truth), routes=results, shift=shift)


def analyze(root, checks, task, seed):
    groups, audits = {}, {}
    for mode, runs in TASKS[task].items():
        groups[mode], audits[mode] = cohort(root, checks, runs)
    replay = original(groups["imagery"]) if task == "unilateral" else None
    keep = set(groups["execution"]) & set(groups["imagery"])
    train, held = {}, {}
    for mode, rows in groups.items():
        train[mode], held[mode] = split(rows, keep)
        audits[mode]["unpairedTrials"] = sum(len(p) for who, p in rows.items() if who not in keep)
    n = len(held["imagery"])
    draws = np.random.default_rng(seed).integers(n, size=(DRAWS, n))
    targets = {}
    for target, test in held.items():
        routes = {("within" if mode == target else "cross"): predict(rows, test) for mode, rows in train.items()}
        targets[target] = evaluate(test, routes, draws)
    return dict(audits=audits, training=len(train["imagery"]), held=n, seed=seed,
                trainTrials={k: sum(map(len, v)) for k, v in train.items()}, targets=targets,
                **(dict(original=replay) if replay else {}))


def study(root):
    checks = release(root)
    baseline = Counter()
    for name in source.NAMES:
        baseline.update(load(root, name, checks[name])["audit"])
    totals = baseline.copy()
    tasks = {}
    for i, task in enumerate(TASKS):
        tasks[task] = analyze(root, checks, task, 3701+i)
        for audit in tasks[task]["audits"].values():
            totals.update({k: audit[k] for k in baseline})
    ensure(totals["files"] == 1526 and baseline["files"] == 218, "Incomplete release")
    return dict(schema="cerbro-motor-transfer-v1", protocol=PROTOCOL, draws=DRAWS,
                indexSha256=source.PIN, reductionSha256=version(), scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                versions=dict(numpy=np.__version__, scipy=eeg.scipy.__version__, mne=eeg.mne.__version__),
                attribution="Schalk G (2009), PhysioNet EEGMMIDB v1.0.0, doi:10.13026/C28G6P, ODC-By 1.0",
                limitations="Instructions only. Visual cues, order and muscle activity can drive prediction. Single study.",
                totals=dict(totals), baseline=dict(baseline), tasks=tasks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(study(private(parser.parse_args().cache)), sort_keys=True, allow_nan=False))
