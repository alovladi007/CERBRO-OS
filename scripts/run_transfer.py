"""Cross-mode, crossed-run sensitivity using locked, private EEGMMIDB reductions."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np

import cross_task as ct
import history_balance as hb
import history_transfer as ht
from cross_task import eeg, ensure, private
from motor_collect import locked

PLAN = "c7010c990b31ef23f03ef5b62b7169436fd19896"


def methods():
    files = [Path(__file__), Path(ht.__file__), Path(hb.__file__), Path(ct.__file__),
             Path(ht.stability.__file__)]
    return sha256(b"".join(p.read_bytes() for p in files)).hexdigest()


def rates(scores, draws):
    ordinary, balanced = scores
    return dict(ordinary=float(ordinary.mean()), balanced=float(balanced.mean()),
                change=ct.estimate(balanced-ordinary, draws))


def contrast(grid, draws):
    """Axes are omitted position, test position, strategy, participant."""
    ensure(grid.ndim == 4 and grid.shape[:3] == (3, 3, 2) and np.isfinite(grid).all()
           and grid.min() >= 0 and grid.max() <= 1+1e-12, "Invalid score grid")
    mask = np.eye(3, dtype=bool)
    same, other = grid[mask].mean(axis=0), grid[~mask].mean(axis=0)
    a, b = same-other
    return dict(same=rates(same, draws), other=rates(other, draws),
                ordinary=ct.estimate(a, draws), balanced=ct.estimate(b, draws),
                interaction=ct.estimate(b-a, draws))


def score(people, decisions):
    truth = eeg.column(people, "label")
    ensure(decisions.shape == (2, len(truth)), "Wrong trial count")
    cells = ct.paired(truth, *decisions)
    # Direct per-person confusion matrices independently check the fast recall scorer.
    fast = ht.stability.recalls(people)
    cuts = np.cumsum(list(map(len, people)))[:-1]
    scores = []
    for pred in decisions:
        matrices = np.stack([eeg.mi.matrix(p, q) for p, q in zip(people, np.split(pred, cuts))])
        values = eeg.accuracy(matrices)
        ensure(np.allclose(values, fast(pred), rtol=0, atol=1e-12), "Recall disagreement")
        scores.append(values)
    return np.stack(scores), cells


def direction(train, test, runs, source, target, reference, draws):
    src, dst = runs[source], runs[target]
    tests = [hb.restrict(test[target], r, False) for r in dst]
    counts = [sum(map(len, part)) for part in tests]
    ensure(sum(counts) == sum(map(len, test[target])), "Test runs do not partition trials")
    grid = np.empty((3, 3, 2, len(test[target])))
    rows = []
    for i, omitted in enumerate(src):
        training = hb.restrict(train[source], omitted, True)
        ensure(all({r["run"] for r in p} == set(src)-{omitted} for p in training),
               "Training runs overlap omission or are missing")
        same = hb.restrict(test[source], omitted, False)
        x = np.concatenate([eeg.column(p, "spatial") for p in [*tests, same]])
        pred = ht.Fit(training).predict(x, np.arange(len(training)), check=True)
        splits = np.split(pred, np.cumsum(counts), axis=1)
        same_scores, paired = score(same, splits[-1])
        old = reference[source]["rows"][i+1]
        ensure(old["run"] == omitted and np.array_equal(paired, np.sum(list(old["cells"].values()), axis=0))
               and np.allclose(same_scores.mean(axis=1), [old["ordinary"], old["balanced"]],
                               atol=1e-12, rtol=0), "Same-mode run replay changed")
        columns = []
        for j, held in enumerate(tests):
            values, cells = score(held, splits[j])
            grid[i, j] = values
            columns.append(dict(run=dst[j], trials=counts[j], cells=cells, **rates(values, draws)))
        rows.append(dict(omitted=omitted, trainingTrials=sum(map(len, training)), tests=columns))
    return dict(source=source, trials=sum(counts), rows=rows, summary=contrast(grid, draws))


def study(root):
    main = hb.reference()
    ref = ht.published("history-balance-evidence.mjs", "balance")
    ensure(ct.source.PIN == main["indexSha256"] == ref["indexSha256"] and
           ct.version() == main["reductionSha256"] == ref["reductionSha256"] and
           ref["protocol"] == hb.PLAN, "Release or reference mismatch")
    checks = ct.release(root)
    tasks = {}
    for task, runs in ct.TASKS.items():
        groups = {m: ct.cohort(root, checks, r)[0] for m, r in runs.items()}
        train, test = ht.verify_groups(groups)
        n, h = len(train["imagery"]), len(test["imagery"])
        arm = main["tasks"][task]
        ensure((n, h) == (arm["training"], arm["held"]), "Participant counts changed")
        seed = 61225 + int(task == "bilateral")
        draws = np.random.default_rng(seed).integers(h, size=(ct.DRAWS, h))
        targets = {}
        for source, target in (ht.MODES, ht.MODES[::-1]):
            item = direction(train, test, runs, source, target, ref["tasks"][task], draws)
            ensure(item["trials"] == arm["targets"][target]["trials"] and
                   sum(r["trainingTrials"] for r in item["rows"]) == 2*arm["trainTrials"][source],
                   "Run accounting failed")
            targets[target] = item
        tasks[task] = dict(seed=seed, training=n, held=h, targets=targets)
    return dict(schema="cerbro-run-transfer-v1", protocol=PLAN, indexSha256=ct.source.PIN,
                reductionSha256=ct.version(), scriptSha256=methods(), attribution=main["attribution"],
                draws=ct.DRAWS, tasks=tasks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    path = private(parser.parse_args().cache)
    with locked(path, False):
        print(json.dumps(study(path), allow_nan=False, sort_keys=True))
