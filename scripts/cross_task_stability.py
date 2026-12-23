"""Training-refit and instruction-order checks for the two movement contrasts."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np
from scipy.linalg import eigh

import cross_task as ct
from cross_task import eeg, ensure, private

PLAN = "d9655c700b97382fb62b3fdcd8320c43a1bc024b"
REPLICATES = 1000
MODES = ("execution", "imagery")


def transitions(rows, predictions):
    y = eeg.column(rows, "label")
    previous = eeg.column(rows, "sequence")[:, 0]
    ensure(np.isin(previous, (-1, 0, 1)).all(), "Unknown instruction")
    results = {}
    conditions = {"first": previous == 0, "repeat": previous == y, "switch": previous == -y}
    for key in ("history", "post", "control", "combined"):
        pred = predictions[key]
        cells = {}
        for label, condition in conditions.items():
            cells[label] = []
            for side in (-1, 1):
                pick = (y == side) & condition
                correct = int((pred[pick] == side).sum())
                cells[label].append([correct, int(pick.sum())])
        totals = np.sum(list(cells.values()), axis=0)
        expected = eeg.mi.matrix([r for p in rows for r in p], pred)
        ensure(np.array_equal(totals[:, 0], expected.diagonal()) and
               np.array_equal(totals[:, 1], expected.sum(axis=1)), "Missing decision")
        values = np.array([cells["repeat"], cells["switch"]])
        ensure(np.all(values[:, :, 1] > 0), "Missing transition")
        results[key] = dict(cells=cells, equal=float(np.mean(values[:, :, 0]/values[:, :, 1])),
                            observed=float(values[:, :, 0].sum()/values[:, :, 1].sum()))
    return results


class Spatial:
    """Fit on repeated participants using exact trial multiplicities."""
    def __init__(self, people, targets):
        self.labels = eeg.column(people, "label")
        self.groups = np.repeat(np.arange(len(people)), list(map(len, people)))
        self.sizes = np.array(list(map(len, people)))
        self.x = eeg.column(people, "spatial")
        self.test = np.concatenate([eeg.column(t, "spatial") for t in targets])
        # Participant sums are sufficient for spatial filter fitting.
        self.sums = np.zeros((len(people), 2, 3, 10, 10))
        self.counts = np.zeros((len(people), 2))
        for j, side in enumerate((-1, 1)):
            which = self.labels == side
            np.add.at(self.sums[:, j], self.groups[which], self.x[which])
            np.add.at(self.counts[:, j], self.groups[which], 1)

    def decisions(self, chosen):
        w = np.bincount(chosen, minlength=len(self.sizes))
        ensure(len(w) == len(self.sizes) and w.sum() > 0, "Invalid training draw")
        size = w @ self.counts
        ensure(np.all(size > 0), "Missing training class")
        a, b = .9*np.tensordot(w, self.sums, axes=1)/size[:, None, None, None]+.01*np.eye(10)
        basis = np.stack([eigh(l, l+r)[1][:, [0, 1, 8, 9]] for l, r in zip(a, b)])
        x = eeg.project(self.x, basis)
        mass = w[self.groups]
        weights = mass / mass.sum()
        center = weights @ x
        scale = np.sqrt(weights @ ((x-center)**2))
        scale[scale < 1e-10] = 1
        z = (x-center)/scale
        intercept = weights @ self.labels
        coef = np.linalg.solve(z.T @ (z*mass[:, None])+10*np.eye(z.shape[1]),
                               z.T @ ((self.labels-intercept)*mass))
        scores = (eeg.project(self.test, basis)-center) @ (coef/scale)+intercept
        ensure(np.isfinite(scores).all(), "Nonfinite score")
        return np.where(scores >= 0, 1, -1)


def recalls(test):
    y = eeg.column(test, "label")
    offsets = np.cumsum([0]+list(map(len, test)))[:-1]
    weights = np.zeros(len(y))
    for label in (-1, 1):
        counts = np.add.reduceat(y == label, offsets)
        ensure((counts > 0).all(), "Missing test class")
        weights += (y == label)*np.repeat(.5/counts, list(map(len, test)))
    return lambda pred: np.add.reduceat(weights * (pred == y), offsets)


def sensitivity(train, test, seed, draws=REPLICATES):
    targets = [test[k] for k in MODES]
    n = len(train["execution"])
    m = len(test["execution"])
    ensure(len(train["imagery"]) == n and len(test["imagery"]) == m, "Unpaired inputs")
    models = [Spatial(train[k], targets) for k in MODES]
    lengths = [sum(map(len, t)) for t in targets]
    offsets = np.cumsum([0]+lengths)
    score = [recalls(t) for t in targets]
    diagnostic = {}
    for i, model in enumerate(models):
        base = model.decisions(np.arange(n))
        for j, target in enumerate(targets):
            pred = ct.predict(train[MODES[i]], target)
            ensure(np.array_equal(base[offsets[j]:offsets[j+1]], pred["post"]), "Original refit mismatch")
            if i != j:
                diagnostic[MODES[j]] = transitions(target, pred)
    rng = np.random.default_rng(seed)
    result = np.empty((draws, 2))
    for i in range(draws):
        a = rng.integers(n, size=n)
        b = rng.integers(m, size=m)
        pred = [model.decisions(a) for model in models]
        for j in range(2):
            cut = slice(offsets[j], offsets[j+1])
            per_person = score[j](pred[1-j][cut]) - score[j](pred[j][cut])
            result[i, j] = per_person[b].mean()
        if (i+1) % 100 == 0:
            print(f"{i+1} refit pairs", file=sys.stderr, flush=True)
    stats = {}
    for j, key in enumerate(MODES):
        v = result[:, j]
        stats[key] = dict(interval=np.quantile(v, [.025, .975]).tolist(),
                          positive=int((v > 1e-12).sum()), negative=int((v < -1e-12).sum()),
                          tied=int((abs(v) <= 1e-12).sum()), transitions=diagnostic[key])
    return dict(seed=seed, targets=stats)


def run(root, task):
    checks = ct.release(root)
    people = {k: ct.cohort(root, checks, runs)[0] for k, runs in ct.TASKS[task].items()}
    keep = set(people["imagery"]) & set(people["execution"])
    train, test = {}, {}
    for mode, rows in people.items():
        train[mode], test[mode] = ct.split(rows, keep)
    return dict(schema="cerbro-motor-stability-v1", task=task, plan=PLAN, protocol=ct.PROTOCOL,
                refits=REPLICATES, indexSha256=ct.source.PIN, scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                **sensitivity(train, test, 8351 if task == "unilateral" else 8352))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("task", choices=ct.TASKS)
    args = parser.parse_args()
    print(json.dumps(run(private(args.cache), args.task), sort_keys=True, allow_nan=False))
