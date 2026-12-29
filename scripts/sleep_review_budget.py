"""Offline review-budget study. Retain no per-recording output."""
import argparse
from fractions import Fraction
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

if __name__ == "__main__":
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[name] = "1"

import numpy as np

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import sleep_stage_mix as mix
from sleep_stage_mix import ensure, linear, private, transfer

PROTOCOL = "31ecb71b82ce1992735dfc10e6414b3a18fd0190"
PINS = {
    "docs/SLEEP-REVIEW-BUDGET-PLAN.md": "b468d6b3d718fced86bb49783c1457b2e60729e8f60dca4efd88695e4053431a",
    "scripts/sleep_stage_mix.py": "f0471bf7be02e5426457f817c158cbe69349307978f62badf25cea8c752255ea",
    "scripts/sleep_replay.py": "91c3ae8c26069384c7460c84cc414eec35fce471aacb8ab7f3fca29710703919",
    "scripts/sleep_overlap.py": "56c41cc9f79eb255706cddc9deb3949ccabab3076cca0db8c0b4d11e26d07fa7",
    "scripts/verify_sleep_overlap.py": "61945e86d679a06186de9869320c041ff92f83ad2d79ffcf05f2ac87e48bf5f9",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
}
DRAWS, SEED = 10000, 821
RULES = ("margin", "disagreement", "uniform")
PAIRS = {"marginUniform": (0, 2), "disagreementUniform": (1, 2), "disagreementMargin": (1, 0)}


def references():
    for name, pin in PINS.items():
        path = mix.ROOT / name
        ensure(path.is_file() and not path.is_symlink() and path.stat().st_size < 100000 and
               sha256(path.read_bytes()).hexdigest() == pin, "Input pin mismatch")
    return mix.references()


def select(scores, eeg):
    """Return just the frozen, label-blind decisions in retained recording order."""
    ensure(scores.ndim == 2 and scores.shape[1] == 5 and 10 <= len(scores) <= 2880 and
           scores.dtype.kind == "f" and np.isfinite(scores).all() and
           eeg.shape == (len(scores),) and eeg.dtype.kind in "iu" and np.isin(eeg, range(5)).all(),
           "Invalid scores or review budget")
    n = len(scores)
    k = n // 10
    top = np.partition(scores, -2, axis=1)[:, -2:]
    margin = top[:, 1] - top[:, 0]
    ensure(np.isfinite(margin).all() and np.all(margin >= 0), "Invalid margins")
    same = scores.argmax(axis=1) == eeg
    order = np.arange(n)
    picks = np.zeros((n, 2), dtype=bool)
    picks[np.lexsort((order, margin))[:k], 0] = True
    picks[np.lexsort((order, margin, same))[:k], 1] = True
    # Reconstruct both rules from raw scores with ordinary scalar comparisons.
    rows = []
    for i, row in enumerate(scores.tolist()):
        first, second = sorted(row, reverse=True)[:2]
        rows.append((row.index(first) == int(eeg[i]), first - second, i))
    for j, field in enumerate((1, 0)):
        ranked = sorted(row[field:] for row in rows)
        reference = sorted(row[-1] for row in ranked[:k])
        ensure(reference == np.flatnonzero(picks[:, j]).tolist(), "Review ranking mismatch")
    return picks


def selections(x, models, predictions):
    design = np.column_stack([x[:, linear.GROUPS["combined"]], np.ones(len(x))])
    scores = [design @ model for model in models["combined"]]
    ensure(len(scores) == 2 and all(np.array_equal(s.argmax(axis=1), predictions["combined"])
           for s in scores) and np.allclose(*scores, atol=1e-8, rtol=0), "Model disagreement")
    first, second = [select(s, predictions["eeg"]) for s in scores]
    ensure(np.array_equal(first, second), "The two numerical solvers selected different epochs")
    return first


def count(y, combined, positions, length, picks):
    """Counts by stage, adjacency, reference disagreement and selection bit mask."""
    n = len(y)
    ensure(10 <= n <= length <= 2880 and picks.dtype == bool and picks.shape == (n, 2) and
           np.all(picks.sum(axis=0) == n // 10) and positions.shape == (n,) and y.shape == (n,)
           and combined.shape == y.shape and all(v.dtype.kind in "iu" and np.isin(v, range(5)).all()
           for v in (y, combined)) and np.isfinite(positions).all(), "Invalid review selection")
    grid = np.floor(positions * length).astype(int)
    ensure(grid[0] >= 0 and grid[-1] < length and (np.diff(grid) > 0).all() and
           np.allclose(grid + .5, positions * length, rtol=0, atol=1e-9), "Invalid epoch positions")
    group = np.r_[2, np.where(np.diff(grid) == 1, (y[1:] == y[:-1]).astype(int), 2)]
    cells = np.zeros((5, 3, 2, 4), dtype=np.int64)
    np.add.at(cells, (y, group, (combined != y).astype(int),
                      picks[:, 0].astype(int) + 2 * picks[:, 1]), 1)
    direct = np.zeros_like(cells)
    previous = {}
    for i, stage in enumerate(y):
        position = round(float(positions[i]) * length - .5)
        prior = previous.get(position - 1)
        adjacency = 2 if prior is None else int(stage == prior)
        mask = int(picks[i, 0]) | (int(picks[i, 1]) << 1)
        direct[stage, adjacency, int(combined[i] != stage), mask] += 1
        previous[position] = stage
    ensure(cells.sum() == n and np.array_equal(direct, cells), "Independent counts disagree")
    return cells


def replay(training, target, study, prior):
    training, target = private(training), private(target)
    index = training / "index"
    ensure(not training.is_relative_to(target) and not target.is_relative_to(training) and
           index.is_file() and not index.is_symlink() and index.stat().st_size < 100000,
           "Separate restricted caches required")
    pairs = transfer.inventory(index.read_bytes())
    gram, qr = linear.train_statistics(linear.nights(training, linear.paired.published()))
    ensure(gram[:, :, -1, -1].sum() == 408916, "Unexpected training scope")
    models = {k: linear.fit(gram, qr, -1, cols) for k, cols in linear.GROUPS.items()}
    totals = {k: np.zeros((5, 5), dtype=np.int64) for k in models}
    tables = np.zeros((22, 2, 5, 4, 3, 2), dtype=np.int64)
    joint = np.zeros((3, 5, 4), dtype=np.int64)
    confusion = np.zeros((3, 2, 5, 5), dtype=np.int64)
    ordered = np.zeros((5, 5, 4), dtype=np.int64)
    counts = np.zeros(22, dtype=int)
    audit = np.zeros(4, dtype=int)
    trailing = 0
    summary = np.zeros((22, 2, 5, 3, 2, 4), dtype=np.int64)
    people = sorted({key[:5] for key in pairs})
    ensure(len(people) == 22 and len(pairs) == 44, "Unexpected target scope")
    for key, pair in sorted(pairs.items()):
        person = people.index(key[:5])
        (_, x, y, _, checks, tail), = transfer.rows(target, {key: pair})
        ensure(counts[person] < 2 and checks[0] - checks[1:].sum() == len(y), "Invalid night accounting")
        predictions = {k: linear.predict(x[:, cols], models[k]) for k, cols in linear.GROUPS.items()}
        frozen = selections(x, models, predictions)
        combined = predictions["combined"]
        row = count(y, combined, x[:, -1], checks[0], frozen)
        for k, pred in predictions.items():
            np.add.at(totals[k], (y, pred), 1)
        table, correct, matrices, transitions = mix.night(
            y, x[:, -1], checks[0], predictions["eeg"], combined)
        ensure(np.array_equal(table.sum(axis=1), row.sum(axis=-1)), "Incorrect reference grid")
        summary[person, counts[person]] = row
        tables[person, counts[person]] = table
        counts[person] += 1
        audit += checks
        trailing += tail
        joint += correct
        confusion += matrices
        ordered += transitions
    ensure(np.all(counts == 2) and trailing == study["trailingSeconds"] == 430 and
           dict(zip(("epochs", "unknown", "movement", "amplitude"), audit.tolist())) == study["audit"] and
           audit[0] == 45446, "Incomplete external cohort")
    ensure(np.all(tables.sum(axis=(2, 3, 5))[:, :, :2] > 0), "Missing change or stable group in one night")
    mix.reconcile(study, prior, tables, totals, joint, confusion, ordered)
    return summary


def validated(data):
    ensure(data.shape == (22, 2, 5, 3, 2, 4) and data.dtype == np.int64
           and np.all((data >= 0) & (data <= 2880)), "Unexpected review table")
    table = data.sum(axis=(2, 3))
    n = table.sum(axis=(2, 3))
    ensure(((10 <= n) & (n <= 2880)).all() and
           all(np.array_equal(table[:, :, :, (j, 3)].sum(axis=(2, 3)), n // 10)
               for j in (1, 2)), "Per-night review allocation changed")
    return table, n


def cell(table, n):
    # The uniform probability is computed from the whole night, even within a stratum.
    ensure(table.shape == (22, 2, 2, 4) and n.shape == (22, 2), "Bad stratum")
    totals = table.sum(axis=(0, 1))
    errors = int(totals[1].sum())
    answer = dict(epochs=int(totals.sum()), errors=errors)
    for k, name in enumerate(RULES[:2], 1):
        found = int(totals[1, [k, 3]].sum())
        answer[name] = dict(selected=int(totals[:, [k, 3]].sum()), found=found, missed=errors-found)
    answer["common"] = dict(selected=int(totals[:, 3].sum()), found=int(totals[1, 3]))
    def expected(counts):
        return float(sum(Fraction(int(c) * (int(total)//10), int(total))
                         for c, total in zip(counts.flat, n.flat, strict=True)))
    answer["uniform"] = dict(expectedSelected=expected(table.sum(axis=(2, 3))),
                             expectedFound=expected(table[:, :, 1].sum(axis=-1)))
    return answer


def paired(table, n):
    selected = (n // 10).sum(axis=1)
    errors = table[:, :, 1].sum(axis=2)
    ensure((errors.sum(axis=1) > 0).all(), "Undefined participant coverage")
    found = []
    for i in range(22):
        correct = [int(table[i, :, 1, [k, 3]].sum()) for k in (1, 2)]
        random = sum(Fraction(int(e)*(int(total)//10), int(total))
                     for e, total in zip(errors[i], n[i], strict=True))
        found.append([*correct, random])
    coverage = np.array(found, dtype=float) / errors.sum(axis=1)[:, None]
    precision = np.array(found, dtype=float) / selected[:, None]
    means = {k: {"coverage": float(coverage[:, j].mean()), "yield": float(precision[:, j].mean())}
             for j, k in enumerate(RULES)}
    draws = np.random.default_rng(SEED).integers(22, size=(DRAWS, 22))
    weights = np.zeros_like(draws)
    np.add.at(weights, (np.arange(DRAWS)[:, None], draws), 1)
    comparisons = {}
    for name, (a, b) in PAIRS.items():
        diff = coverage[:, a] - coverage[:, b]
        repeats = diff[draws].mean(axis=1)
        ensure(np.allclose(repeats, (weights @ diff) / 22, rtol=0, atol=1e-14), "Bootstrap mismatch")
        improved = sum(row[a] > row[b] for row in found)
        worsened = sum(row[a] < row[b] for row in found)
        comparisons[name] = dict(difference=float(diff.mean()),
                                 interval=np.quantile(repeats, [.025, .975]).tolist(),
                                 improved=improved, worsened=worsened, tied=22-improved-worsened)
    return dict(means=means, comparisons=comparisons)


def summarize(data):
    table, n = validated(data)
    by_stage = data.sum(axis=3)
    by_group = data.sum(axis=2)
    ensure(np.array_equal(by_stage.sum(axis=2), table) and np.array_equal(by_group.sum(axis=2), table),
           "Inconsistent partitions")
    return dict(total=cell(table, n),
                byStage=[cell(by_stage[:, :, i], n) for i in range(5)],
                byPosition={name: cell(by_group[:, :, i], n) for i, name in enumerate(mix.GROUPS)},
                **paired(table, n))


def run(training, target):
    study, prior = references()
    data = replay(training, target, study, prior)
    ensure(data.sum() == 39835 and references() == (study, prior), "Study definition changed")
    return dict(schema="cerebro-sleep-review-budget-v1", protocol=PROTOCOL, index=study["index"],
                features=study["sourceFeatures"], attribution=study["attribution"], doi=study["doi"],
                license=study["license"], stages=study["stages"], people=22, nights=44, epochs=39835,
                audit=study["audit"], trailingSeconds=study["trailingSeconds"],
                bootstrap=dict(draws=DRAWS, seed=SEED, unit="participant"),
                limits="Secondary analysis of the same 44 nights. Selection uses retained epochs only. "
                       "Intervals condition on fixed models. No human review or clinical use was evaluated.",
                **summarize(data))


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.training, args.target), sort_keys=True, indent=2, allow_nan=False))
    except Exception:
        sys.exit("No report. Verify local inputs, cohort, solver agreement and frozen counts.")
