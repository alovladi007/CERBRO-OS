"""Paired history reweighting across execution and imagery. Private input, aggregate output."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np

import cross_task as ct
import cross_task_stability as stability
import history_balance as hb
from cross_task import eeg, ensure, private
from motor_collect import locked

PLAN = "539112372b2092fd6b17dc8c58f9e90a53a928de"
MODES = ("execution", "imagery")
DRAWS = 1000
LIB = Path(__file__).resolve().parents[1]/"web/lib"


def published(file, name):
    text = (LIB/file).read_text().split("export const "+name+" = ")[1]
    return json.JSONDecoder().raw_decode(text)[0]


def verify_groups(groups):
    """Both sources must use identical ordered IDs on each side of the split."""
    keep = set(groups["execution"]) & set(groups["imagery"])
    train, test = {}, {}
    ordered = {k: [s for s in groups[k] if s in keep] for k in MODES}
    ensure(ordered["execution"] == ordered["imagery"], "Unpaired person order")
    for mode in MODES:
        train[mode], test[mode] = ct.split(groups[mode], keep)
    return train, test


def samples(lengths, selected):
    """Retain whole people, duplicating all trials on repeated draws."""
    boundaries = np.cumsum([0, *lengths])
    ensure(len(selected) == len(lengths) and np.all((selected >= 0) & (selected < len(lengths))),
           "Invalid participant draw")
    return np.concatenate([np.arange(boundaries[i], boundaries[i+1]) for i in selected])


class Fit:
    def __init__(self, train):
        self.lengths = list(map(len, train))
        self.x = eeg.column(train, "spatial")
        self.y = eeg.column(train, "label")
        self.previous = eeg.column(train, "sequence")[:, 0]

    def predict(self, held, selected, check=False):
        rows = samples(self.lengths, selected)
        x, y = self.x[rows], self.y[rows]
        mass, _ = hb.balance(y, self.previous[rows])
        ordinary = eeg.decode(x, y, held)
        balanced = hb.spatial(x, y, mass, held)
        if check:
            for pred, w in [(ordinary, np.ones(len(rows))), (balanced, mass)]:
                ensure(np.array_equal(pred, hb.spatial(x, y, w, held, independent=True)),
                       "Independent solver disagreement")
        return np.stack([ordinary, balanced])


def effects(scores):
    # scores[training mode, strategy, person] for ONE test mode in within/cross order.
    within, cross = scores[:, 1]-scores[:, 0]
    return {"within": within, "cross": cross, "interaction": cross-within,
            "shift": scores[1, 0]-scores[0, 0]}


def summary(values):
    ensure(len(values) == DRAWS and np.isfinite(values).all(), "Incomplete draws")
    return dict(interval=np.quantile(values, [.025, .975]).tolist(),
                positive=int((values > 1e-12).sum()), negative=int((values < -1e-12).sum()),
                tied=int((abs(values) <= 1e-12).sum()))


def point(scores, predictions, test, target, same, draws):
    truth = eeg.column(test, "label")
    values = {}
    for i, route in enumerate(("within", "cross")):
        original = target["routes"][route]["models"]["post"]
        cells = ct.paired(truth, *predictions[i])
        ordinary, balanced = scores[i].mean(axis=1)
        for j, (both, gain, loss, neither) in enumerate(cells):
            ensure(original["confusion"][j][j] == both+loss and
                   original["confusion"][j][1-j] == gain+neither, "Ordinary confusion changed")
        ensure(abs(original["mean"]-ordinary) < 1e-12, "Ordinary score changed")
        if i == 0:
            ensure(abs(balanced-same["balanced"]) < 1e-12 and
                   np.array_equal(cells, np.sum(list(same["cells"].values()), axis=0)),
                   "Same-mode results changed")
        values[route] = dict(ordinary=float(ordinary), balanced=float(balanced), cells=cells)
    for key, delta in effects(scores).items():
        if key != "shift":
            values.setdefault(key, {}).update(ct.estimate(delta, draws))
    return values


def analyze(root, task):
    ref = hb.reference()
    old = published("cross-task-evidence.mjs", "stability")[task]
    balance = published("history-balance-evidence.mjs", "balance")
    arm = ref["tasks"][task]
    ensure(ref["indexSha256"] == ct.source.PIN and ref["reductionSha256"] == ct.version()
           and old["refits"] == DRAWS and balance["protocol"] == hb.PLAN, "Source mismatch")
    checks = ct.release(root)
    groups = {m: ct.cohort(root, checks, ct.TASKS[task][m])[0] for m in MODES}
    train, test = verify_groups(groups)
    n, h = len(train["imagery"]), len(test["imagery"])
    ensure((n, h) == (arm["training"], arm["held"]), "Split mismatch")
    models = [Fit(train[m]) for m in MODES]
    x = np.concatenate([eeg.column(test[m], "spatial") for m in MODES])
    border = sum(map(len, test["execution"]))
    score = [stability.recalls(test[m]) for m in MODES]
    index = int(task == "bilateral")
    seed = 8351+index
    rng = np.random.default_rng(seed)
    fixed = np.random.default_rng(3701+index).integers(h, size=(ct.DRAWS, h))
    targets, draws = {}, {m: {} for m in MODES}
    for i in range(-1, DRAWS):
        selected = np.arange(n) if i < 0 else rng.integers(n, size=n)
        people = np.arange(h) if i < 0 else rng.integers(h, size=h)
        decisions = np.stack([model.predict(x, selected, i < 0) for model in models])
        for j, mode in enumerate(MODES):
            pred = decisions[[j, 1-j], :, slice(None, border) if j == 0 else slice(border, None)]
            scores = np.array([[score[j](p) for p in pair] for pair in pred])
            if i < 0:
                targets[mode] = point(scores, pred, test[mode], arm["targets"][mode],
                                      balance["tasks"][task][mode]["rows"][0], fixed)
            else:
                for key, v in effects(scores).items():
                    draws[mode].setdefault(key, []).append(v[people].mean())
        if (i+1) % 100 == 0:
            print(task, i+1, "paired draws", file=sys.stderr, flush=True)
    for mode in MODES:
        for key, v in draws[mode].items():
            fit = summary(np.asarray(v))
            if key == "shift":
                expected = old["targets"][mode]
                ensure(hb.matches(fit, {k: expected[k] for k in fit}), "Original refits changed")
            else:
                targets[mode][key]["refit"] = fit
    return dict(schema="cerbro-history-transfer-v1", task=task, protocol=PLAN,
                indexSha256=ct.source.PIN, reductionSha256=ct.version(), attribution=ref["attribution"],
                scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                training=n, held=h, refits=DRAWS, seed=seed, testDraws=ct.DRAWS,
                testSeed=3701+index, targets=targets)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("task", choices=ct.TASKS)
    args = parser.parse_args()
    path = private(args.cache)
    with locked(path, False):
        print(json.dumps(analyze(path, args.task), sort_keys=True, allow_nan=False))
