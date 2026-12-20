"""Paired training and test resampling for cross-mode run positions."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys

import numpy as np

import run_transfer as rt
from run_transfer import ct, eeg, ensure, hb, ht, locked, private

PLAN = "1657def9c7e22ae272aac9a17ec6ec301f8fa9c0"
KEYS = ("ordinary", "balanced", "interaction", "same", "other")


def contrasts(grid):
    """Return vectors, not independent estimates for each scored run."""
    mask = np.eye(3, dtype=bool)
    same, other = grid[mask].mean(axis=0), grid[~mask].mean(axis=0)
    a, b = same-other
    return np.stack([a, b, b-a, same[1]-same[0], other[1]-other[0]])


class Direction:
    def __init__(self, train, test, runs, source, target):
        self.models = [ht.Fit(hb.restrict(train[source], r, True)) for r in runs[source]]
        self.parts = [hb.restrict(test[target], r, False) for r in runs[target]]
        self.x = np.concatenate([eeg.column(p, "spatial") for p in self.parts])
        self.cuts = np.cumsum([sum(map(len, p)) for p in self.parts])[:-1]
        self.score = [ht.stability.recalls(p) for p in self.parts]

    def evaluate(self, selected, reference=None):
        scores = np.empty((3, 3, 2, len(self.parts[0])))
        for i, model in enumerate(self.models):
            predictions = model.predict(self.x, selected, reference is not None)
            for j, pair in enumerate(np.split(predictions, self.cuts, axis=1)):
                scores[i, j] = [self.score[j](pred) for pred in pair]
                if reference is not None:
                    expected = reference["rows"][i]["tests"][j]
                    actual = ct.paired(eeg.column(self.parts[j], "label"), *pair)
                    ensure(actual == expected["cells"] and
                           np.allclose(scores[i, j].mean(axis=1), [expected["ordinary"], expected["balanced"]],
                                       atol=1e-12, rtol=0), "Original run grid mismatch")
        return contrasts(scores)


def analyze(root, task):
    report = ht.published("run-transfer-evidence.mjs", "runTransfer")
    ensure(report["indexSha256"] == ct.source.PIN and report["reductionSha256"] == ct.version()
           and report["scriptSha256"] == rt.methods() and report["protocol"] == rt.PLAN, "Source changed")
    arm = report["tasks"][task]
    runs = ct.TASKS[task]
    checks = ct.release(root)
    groups = {m: ct.cohort(root, checks, runs[m])[0] for m in ht.MODES}
    train, test = ht.verify_groups(groups)
    n, h = len(train["imagery"]), len(test["imagery"])
    ensure((n, h) == (arm["training"], arm["held"]), "Cohort changed")
    models = {dst: Direction(train, test, runs, src, dst) for src, dst in (ht.MODES, ht.MODES[::-1])}
    for mode, model in models.items():
        target = arm["targets"][mode]
        point = model.evaluate(np.arange(n), target).mean(axis=1)
        for key, value in zip(KEYS, point):
            row = target["summary"][key]
            ensure(abs(value-row.get("change", row)["mean"]) < 1e-12, "Original contrast mismatch")
    seed = 8351+int(task == "bilateral")
    rng = np.random.default_rng(seed)
    stats = {k: np.empty((len(KEYS), ht.DRAWS)) for k in ht.MODES}
    for i in range(ht.DRAWS):
        chosen = rng.integers(n, size=n)
        held = rng.integers(h, size=h)
        for mode, model in models.items():
            stats[mode][:, i] = model.evaluate(chosen)[:, held].mean(axis=1)
        if (i+1) % 100 == 0:
            print(task, i+1, "draws", file=sys.stderr, flush=True)
    targets = {m: {key: ht.summary(values) for key, values in zip(KEYS, rows)} for m, rows in stats.items()}
    return dict(schema="cerbro-run-refit-v1", task=task, protocol=PLAN, gridSha256=rt.methods(),
                scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(), indexSha256=ct.source.PIN,
                seed=seed, refits=ht.DRAWS, targets=targets, attribution=report["attribution"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("task", choices=ct.TASKS)
    args = parser.parse_args()
    root = private(args.cache)
    with locked(root, False):
        print(json.dumps(analyze(root, args.task), sort_keys=True, allow_nan=False))
