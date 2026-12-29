"""Offline Sleep-EDF stage standardization. Emit a checked group report only."""
import argparse
from fractions import Fraction
from hashlib import sha256
import json
import os
from pathlib import Path
import sys

if __name__ == "__main__":
    for variable in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
        os.environ[variable] = "1"

import numpy as np

from physionet_fetch import ensure, private
import sleep_telemetry as transfer
from sleep_telemetry import linear

PROTOCOL = "6959007574f4902e34df608f85554a77c8bc9a00"
ROOT = Path(__file__).resolve().parents[1]
PINS = {
    "docs/SLEEP-STAGE-MIX-PLAN.md": "104316b1a473c681242c38c141157a17233a6dda0ba1c4b4b54101b82a11ecd8",
    "scripts/sleep_cassette.py": "56fdce25473fa44e28e839c489c35477501491a8da4e86fba924e6aa4fa4cf0a",
    "scripts/sleep_linear.py": "20cedf21deadee577dfad832567cc08d3b673a184dd52706ba4876c10519983a",
    "scripts/sleep_telemetry.py": "5728458959d8e89b4bb24f5519f36061c4fbf86aa8d4151eaa7a531aea5883eb",
    "scripts/sleep_transitions.py": "67a48dc08b8d82f8f9f745e0127e9f69018d6b26eb05d54018a44e534676a02f",
    "web/lib/sleep-telemetry-evidence.mjs": "8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990",
    "web/lib/sleep-transitions-evidence.mjs": "6a6e98ddda2b00dc770302742f02d9dd80ad27882e5aec27c668b2ff466ff474",
}
DRAWS, SEED = 10000, 820
GROUPS = ("change", "stable", "unpaired")
METHODS = ("eeg", "combined")
JOINT = ("bothCorrect", "corrected", "lost", "bothWrong")


def references():
    refs = {}
    for name, digest in PINS.items():
        path = ROOT / name
        ensure(not path.is_symlink() and path.is_file() and path.stat().st_size < 100000,
               "Missing frozen artifact")
        data = path.read_bytes()
        ensure(sha256(data).hexdigest() == digest, "Frozen artifact changed")
        if name.endswith(".mjs"):
            key = name.split("-")[1]
            payload = data.decode().split(f"export const {key} = ", 1)[1].strip()
            refs[key] = json.loads(payload.removesuffix(";"))
    study, prior = refs["telemetry"], refs["transitions"]
    ensure(study["plan"] == transfer.PLAN == prior["parent"] and
           study["index"] == prior["index"] == transfer.source.INDEX and
           study["sourceFeatures"] == prior["features"] == linear.LOCK.read_text().strip() and
           study["stages"] == prior["stages"] and prior["order"] == list(JOINT) and
           prior["checks"] == dict(epochs=45446, nights=44, trailingSeconds=430) and
           prior["epochs"] == 39835, "Prior studies do not reconcile")
    return study, prior


def night(y, progress, length, eeg, combined):
    """Stage × original recording quarter × group × error, plus prior study audit tables."""
    ensure(isinstance(length, (int, np.integer)) and 1 <= length <= 2880 and
           y.ndim == 1 and 0 < len(y) <= length and progress.shape == y.shape and
           np.isfinite(progress).all() and np.all((progress > 0) & (progress < 1)) and
           all(a.shape == y.shape and a.dtype.kind in "iu" and np.isin(a, range(5)).all()
               for a in (y, eeg, combined)), "Invalid night")
    index = np.rint(progress * length - .5).astype(int)
    ensure(np.all(np.diff(index) > 0) and index[0] >= 0 and index[-1] < length and
           np.allclose(index + .5, progress * length, atol=1e-9, rtol=0), "Invalid epoch positions")
    previous = np.r_[-1, y[:-1].astype(int)]
    paired = np.r_[False, np.diff(index) == 1]
    group = np.where(paired, (previous == y).astype(int), 2)
    quarter = (4 * index + 2) // length
    wrong = (combined != y).astype(int)
    status = (eeg != y).astype(int) + 2 * wrong
    table = np.zeros((5, 4, 3, 2), dtype=np.int64)
    joint = np.zeros((3, 5, 4), dtype=np.int64)
    confusion = np.zeros((3, 2, 5, 5), dtype=np.int64)
    ordered = np.zeros((5, 5, 4), dtype=np.int64)
    np.add.at(table, (y, quarter, group, wrong), 1)
    np.add.at(joint, (group, y, status), 1)
    for k, prediction in enumerate((eeg, combined)):
        np.add.at(confusion[:, k], (group, y, prediction), 1)
    np.add.at(ordered, (previous[paired], y[paired], status[paired]), 1)

    # Independently rebuild the dense original grid, leaving holes at all exclusions.
    direct = np.zeros_like(table)
    grid = np.full(length, -1)
    grid[np.floor(progress * length).astype(int)] = np.arange(len(y))
    for position, row in enumerate(grid):
        if row < 0:
            continue
        prev = grid[position - 1] if position else -1
        kind = 2 if prev < 0 else int(y[row] == y[prev])
        direct[y[row], int((position + .5) / length * 4), kind, int(y[row] != combined[row])] += 1
    ensure(np.array_equal(direct, table) and table.sum() == len(y), "Grid reconstruction failed")
    return table, joint, confusion, ordered


def reconcile(study, prior, tables, totals, joint, confusion, ordered):
    """Every old model and every old transition count must match before standardization."""
    ensure(tables.shape == (22, 2, 5, 4, 3, 2) and joint.shape == (3, 5, 4) and
           confusion.shape == (3, 2, 5, 5) and ordered.shape == (5, 5, 4) and
           set(totals) == set(linear.GROUPS) and all(
               x.dtype == np.int64 and np.all((x >= 0) & (x <= 39835))
               for x in (tables, joint, confusion, ordered, *totals.values())), "Bad count table")
    original = study["scopes"]["full"]
    for method, counts in totals.items():
        ensure(np.array_equal(counts, original["models"][method]["confusion"]), "Model drift")
    stage_pairs = [[stage[k] for k in JOINT] for stage in original["paired"]["stages"]]
    ensure(np.array_equal(joint.sum(axis=0), stage_pairs) and
           np.array_equal(ordered, prior["transitions"]), "Pairing drift")
    diagonal = ordered[np.arange(5), np.arange(5)]
    ensure(np.array_equal(joint[1], diagonal) and np.array_equal(joint[0], ordered.sum(axis=0) - diagonal),
           "Change and stable counts disagree")
    grid = tables.sum(axis=(0, 1, 3)).transpose(1, 0, 2)
    ensure(grid.sum() == 39835 and np.array_equal(grid.sum(axis=-1), joint.sum(axis=-1)) and
           np.array_equal(grid[:, :, 1], joint[:, :, 2:].sum(axis=-1)), "Stratified error drift")
    for i, group in enumerate(GROUPS):
        expected = prior["groups"][group]
        ensure(grid[i].sum() == expected["epochs"] and
               np.array_equal(joint[i].sum(axis=0), [expected["paired"][k] for k in JOINT]),
               "Group drift")
        for j, name in enumerate(METHODS):
            ensure(np.array_equal(confusion[i, j], expected["confusion"][name]) and
                   np.array_equal(confusion[i, j].sum(axis=1), grid[i].sum(axis=1)) and
                   np.array_equal(confusion[i, j].diagonal(), joint[i, :, 0] + joint[i, :, 2 - j]),
                   "Grouped confusion drift")


def replay(training, target, study, prior):
    training, target = private(training), private(target)
    index = training / "index"
    ensure(training != target and index.is_file() and not index.is_symlink() and
           index.stat().st_size < 100000, "Separate private caches and verified index required")
    pairs = transfer.inventory(index.read_bytes())
    g, r = linear.train_statistics(linear.nights(training, linear.paired.published()))
    ensure(g[:, :, -1, -1].sum() == 408916, "Unexpected training scope")
    models = {name: linear.fit(g, r, -1, cols) for name, cols in linear.GROUPS.items()}
    totals = {name: np.zeros((5, 5), dtype=np.int64) for name in models}
    tables = np.zeros((22, 2, 5, 4, 3, 2), dtype=np.int64)
    joint = np.zeros((3, 5, 4), dtype=np.int64)
    confusion = np.zeros((3, 2, 5, 5), dtype=np.int64)
    ordered = np.zeros((5, 5, 4), dtype=np.int64)
    counts = np.zeros(22, dtype=int)
    audit = np.zeros(4, dtype=int)
    trailing = 0
    # Use the unchanged loader on one recording at a time to release its bytes promptly.
    people = sorted({key[:5] for key in pairs})
    for key, pair in sorted(pairs.items()):
        person = people.index(key[:5])
        (_, x, y, _, checks, tail), = transfer.rows(target, {key: pair})
        ensure(counts[person] < 2 and checks[0] - checks[1:].sum() == len(y), "Invalid night accounting")
        predictions = {k: linear.predict(x[:, cols], models[k]) for k, cols in linear.GROUPS.items()}
        for method, pred in predictions.items():
            np.add.at(totals[method], (y, pred), 1)
        table, correct, matrices, transitions = night(
            y, x[:, -1], checks[0], predictions["eeg"], predictions["combined"])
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
    reconcile(study, prior, tables, totals, joint, confusion, ordered)
    return tables


def rates(table):
    """One night, either 5 or 20 strata. Comparator rates use only this night's stable epochs."""
    ensure(table.shape in ((5, 1, 3, 2), (5, 4, 3, 2)) and table.dtype == np.int64 and
           np.all((table >= 0) & (table <= 2880)) and table.sum() <= 2880, "Invalid night table")
    c, s = table[:, :, :2].sum(axis=-1).transpose(2, 0, 1)
    wc, ws = table[:, :, :2, 1].transpose(2, 0, 1)
    n, m = int(c.sum()), int(s.sum())
    ensure(n and m, "Every night must contain both changes and stable ratings")
    available = (c > 0) & (s > 0)
    support = int(c[available].sum())
    expected = float((c[available] * ws[available] / s[available]).sum())
    wrong = int(wc.sum())
    change, stable = wrong / n, int(ws.sum()) / m
    result = dict(changeError=change, stableError=stable, crudeExcess=change - stable,
                  support=support / n, lowerBound=(wrong - expected - n + support) / n,
                  upperBound=(wrong - expected) / n)
    if support:
        observed = int(wc[available].sum()) / support
        control = expected / support
        result.update(supportedChangeError=observed, standardizedStableError=control,
                      supportedVsAllStable=observed - stable, adjustedExcess=observed - control,
                      supportShift=observed - change, weightingShift=stable - control)
    # Independent exact arithmetic. Assign every change its own comparator probability.
    targets, comparators, baseline = [], [], []
    for ((correct, errors), (right, missed), _) in table.reshape(-1, 3, 2).tolist():
        baseline.extend([0] * right + [1] * missed)
        for error in [0] * correct + [1] * errors:
            targets.append(error)
            comparators.append(Fraction(missed, right + missed) if right + missed else None)
    observed = [t for t, p in zip(targets, comparators) if p is not None]
    probabilities = [p for p in comparators if p is not None]
    mean = lambda values: sum(values, Fraction(0)) / len(values)
    direct = dict(changeError=mean(targets), stableError=mean(baseline),
                  crudeExcess=mean(targets) - mean(baseline),
                  support=Fraction(len(observed), len(targets)),
                  lowerBound=mean([t - (1 if p is None else p) for t, p in zip(targets, comparators)]),
                  upperBound=mean([t - (0 if p is None else p) for t, p in zip(targets, comparators)]))
    if observed:
        direct.update(supportedChangeError=mean(observed), standardizedStableError=mean(probabilities),
                      supportedVsAllStable=mean(observed) - mean(baseline),
                      adjustedExcess=mean([t - p for t, p in zip(observed, probabilities)]),
                      supportShift=mean(observed) - mean(targets), weightingShift=mean(baseline) - mean(probabilities))
    ensure(set(direct) == set(result) and all(abs(result[k] - float(v)) < 1e-14 for k, v in direct.items()),
           "Standardization mismatch")
    return result


def summary_counts(tables):
    """Pool integer counts only. A stable comparator is counted once even when reused."""
    c, s, excluded = np.moveaxis(tables.sum(axis=-1), -1, 0)
    wc, ws, wu = np.moveaxis(tables[..., 1], -1, 0)
    match = (c > 0) & (s > 0)
    return dict(changes=int(c.sum()), changeErrors=int(wc.sum()),
                supported=int(c[match].sum()), supportedErrors=int(wc[match].sum()),
                unsupported=int(c[~match].sum()), stable=int(s.sum()), stableErrors=int(ws.sum()),
                comparators=int(s[match].sum()), comparatorErrors=int(ws[match].sum()),
                unpaired=int(excluded.sum()), unpairedErrors=int(wu.sum()),
                supportedStrata=int(match.sum()), supportedNights=int(match.any(axis=(2, 3)).sum()))


def bootstrap(values):
    """Resample 22 whole people after weighting both of each person's nights equally."""
    ensure(values.ndim == 3 and values.shape[:2] == (22, 2) and values.shape[2] > 0 and
           np.isfinite(values).all() and (np.abs(values) <= 1 + 1e-14).all(), "Incomplete night estimates")
    paired = values.mean(axis=1)
    draws = np.random.default_rng(SEED).integers(0, 22, size=(DRAWS, 22))
    weights = np.zeros((DRAWS, 22), dtype=np.int64)
    np.add.at(weights, (np.arange(DRAWS)[:, None], draws), 1)
    means = weights @ paired / 22
    for j in range(values.shape[2]):
        np.testing.assert_allclose(means[:, j], paired[:, j][draws].mean(axis=1), rtol=0, atol=1e-14)
    intervals = np.quantile(means, [.025, .975], axis=0)
    return [dict(value=float(center), bootstrap95=intervals[:, i].tolist())
            for i, center in enumerate(paired.mean(axis=0))]


def summarize(tables):
    ensure(tables.shape == (22, 2, 5, 4, 3, 2) and tables.dtype == np.int64 and
           np.all((tables >= 0) & (tables <= 2880)), "Missing night data")
    result = {}
    for name, counts in (("stage", tables.sum(axis=3, keepdims=True)), ("stageQuarter", tables)):
        nights = [rates(night) for person in counts for night in person]
        keys = [k for k in nights[0] if all(k in row for row in nights)]
        values = np.array([[night[k] for k in keys] for night in nights]).reshape(22, 2, len(keys))
        estimates = dict(zip(keys, bootstrap(values)))
        crude = {k: estimates.pop(k) for k in ("changeError", "stableError", "crudeExcess")}
        ensure(result.setdefault("crude", crude) == crude, "Crude estimate changed")
        total = summary_counts(counts)
        stages = [summary_counts(counts[:, :, k:k+1]) for k in range(5)]
        ensure(all(total[k] == sum(row[k] for row in stages) for k in total if k != "supportedNights")
               and ("adjustedExcess" in estimates) == (total["supportedNights"] == 44), "Invalid support")
        result[name] = dict(total=total, byStage=stages, estimates=estimates)
    ensure(result["stage"]["total"]["supported"] >= result["stageQuarter"]["total"]["supported"],
           "Nested support mismatch")
    return result


def run(training, target):
    study, prior = references()
    counts = replay(training, target, study, prior)
    report = summarize(counts)
    return dict(schema="cerebro-sleep-stage-mix-v1", protocol=PROTOCOL,
                transferPlan=study["plan"], transitionPlan=prior["protocol"],
                index=study["index"], features=study["sourceFeatures"],
                attribution=study["attribution"], doi=study["doi"], license=study["license"],
                stages=study["stages"], people=22, nights=44, epochs=39835,
                audit=study["audit"], trailingSeconds=study["trailingSeconds"],
                model="combined", scope="full", bootstrap=dict(draws=DRAWS, seed=SEED, unit="participant"),
                limits="Secondary descriptive analysis. Historical ratings define stage changes. "
                       "Bounds reflect missing stable comparators. Intervals condition on the fitted model.",
                **report)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.training, args.target), sort_keys=True, indent=2, allow_nan=False))
    except Exception:
        sys.exit("No report. Check the private caches, frozen study references and scoring agreement.")
