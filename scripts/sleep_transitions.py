"""Reproduce the Sleep Telemetry transfer and summarize errors at adjacent rated epochs."""
import argparse
import json
import os
from pathlib import Path
import sys

import numpy as np

import sleep_telemetry as transfer
from physionet_fetch import ensure, private
from sleep_telemetry import linear
import verify_telemetry

PROTOCOL = "cdc3da6a38cccd5ef232b1c7391f41603b5a4868"
REFERENCE = Path(__file__).resolve().parents[1] / "web/lib/sleep-telemetry-evidence.mjs"
GROUPS = ("change", "stable", "unpaired")
METHODS = ("eeg", "combined")
FIELDS = ("bothCorrect", "corrected", "lost", "bothWrong")
DRAWS, SEED = 10_000, 819


def committed():
    raw = REFERENCE.read_text(encoding="utf-8").strip()
    prefix = "export const telemetry = "
    ensure(raw.startswith(prefix) and raw.endswith(";"), "Expected Telemetry release")
    return json.loads(raw[len(prefix):-1])


def position_groups(y, progress, length):
    """Use the original epoch grid. Gaps remain unpaired even if the two labels agree."""
    ensure(0 < length <= 2880 and y.ndim == 1 and len(y) and progress.shape == y.shape
           and np.isin(y, range(5)).all() and np.isfinite(progress).all()
           and ((progress > 0) & (progress < 1)).all(), "Invalid stage grid")
    continuous = progress * length - .5
    grid = np.rint(continuous).astype(int)
    ensure(np.all(np.diff(grid) > 0) and np.allclose(grid, continuous, atol=1e-9, rtol=0)
           and grid[0] >= 0 and grid[-1] < length, "Invalid epoch positions")
    paired = np.r_[False, np.diff(grid) == 1]
    prior = np.r_[-1, y[:-1]].astype(int)
    group = np.where(paired, (prior == y).astype(int), 2)
    return group, np.where(paired, prior, -1)


def night(y, progress, length, eeg, combined):
    group, prior = position_groups(y, progress, length)
    ensure(all(p.shape == y.shape and np.isin(p, range(5)).all() for p in (eeg, combined)),
           "Invalid prediction")
    # Each bit describes one error, ordered to give [both right, corrected, lost, both wrong].
    bit = (y != eeg).astype(int) + 2 * (y != combined)
    joint = np.zeros((3, 5, 4), dtype=np.int64)
    matrices = np.zeros((3, 2, 5, 5), dtype=np.int64)
    transitions = np.zeros((5, 5, 4), dtype=np.int64)
    np.add.at(joint, (group, y, bit), 1)
    use = prior >= 0
    np.add.at(transitions, (prior[use], y[use], bit[use]), 1)
    for j, p in enumerate((eeg, combined)):
        np.add.at(matrices[:, j], (group, y, p), 1)
    return joint, matrices, transitions


def paired_effects(by_person):
    """Mean participant differences. Keep both nights and both settings in each draw."""
    ensure(by_person.shape == (22, 3, 5, 4) and by_person.dtype == np.int64
           and np.all(by_person >= 0) and np.all(by_person <= 45446), "Invalid participant counts")
    bins = by_person[:, :2].sum(axis=2)
    n = bins.sum(axis=-1)
    ensure((n > 0).all(), "A participant lacks an analysis group")
    gains = (bins[:, :, 1] - bins[:, :, 2]) / n
    x = np.column_stack([gains, gains[:, 0] - gains[:, 1]])
    picks = np.random.default_rng(SEED).integers(0, len(x), size=(DRAWS, len(x)))
    samples = x[picks].mean(axis=1)
    offsets = np.arange(DRAWS)[:, None] * len(x)
    counts = np.bincount((picks + offsets).ravel(), minlength=DRAWS * len(x)).reshape(picks.shape)
    np.testing.assert_allclose(samples, counts @ x / len(x), atol=1e-14, rtol=0)
    intervals = np.quantile(samples, [.025, .975], axis=0)
    return {key: dict(value=float(x[:, i].mean()), bootstrap95=intervals[:, i].tolist())
            for i, key in enumerate(("change", "stable", "changeMinusStable"))}


def reconcile(reference, joint, matrices, transitions, totals):
    """All groups partition the original scores, including wake and every excluded gap."""
    ensure(joint.shape == (22, 3, 5, 4) and matrices.shape == (3, 2, 5, 5)
           and transitions.shape == (5, 5, 4) and set(totals) == set(linear.GROUPS),
           "Unexpected result dimensions")
    ensure(all(a.dtype == np.int64 and (a >= 0).all() and (a <= 45446).all()
               for a in (joint, matrices, transitions, *totals.values())), "Invalid count")
    published = reference["scopes"]["full"]
    for name, matrix in totals.items():
        ensure(np.array_equal(matrix, published["models"][name]["confusion"]),
               "Model differs from the original study")
    counts = joint.sum(axis=0)
    for j, name in enumerate(METHODS):
        ensure(np.array_equal(matrices[:, j].sum(axis=0), totals[name]) and
               np.array_equal(matrices[:, j].sum(axis=-1), counts.sum(axis=-1)) and
               np.array_equal(np.diagonal(matrices[:, j], axis1=1, axis2=2),
                              counts[:, :, 0] + counts[:, :, 2 - j]), "Incorrect grouping")
    expected = [[row[k] for k in FIELDS] for row in published["paired"]["stages"]]
    stable = transitions[np.arange(5), np.arange(5)]
    ensure(np.array_equal(counts.sum(axis=0), expected) and
           np.array_equal(stable, counts[1]) and
           np.array_equal(transitions.sum(axis=0) - stable, counts[0]), "Incorrect transition pairing")


def run(training, target):
    training, target = private(training), private(target)
    ensure(training != target, "Separate input directories required")
    reference = committed()
    validation = verify_telemetry.run(training, target)
    ensure(validation == dict(nights=44, epochs=45446, trailingSeconds=430), "Second parser mismatch")
    pairs = transfer.inventory((training / "index").read_bytes())
    source = linear.paired.published()
    ensure(reference["index"] == transfer.source.INDEX and reference["plan"] == transfer.PLAN
           and reference["sourceFeatures"] == source["featuresSha256"], "Unexpected protocol")
    g, r = linear.train_statistics(linear.nights(training, source))
    ensure(g[:, :, -1, -1].sum() == 408916, "Missing training data")
    models = {k: linear.fit(g, r, -1, cols) for k, cols in linear.GROUPS.items()}
    totals = {k: np.zeros((5, 5), dtype=np.int64) for k in models}
    joint = np.zeros((22, 3, 5, 4), dtype=np.int64)
    matrices = np.zeros((3, 2, 5, 5), dtype=np.int64)
    transitions = np.zeros((5, 5, 4), dtype=np.int64)
    nights = np.zeros(22, dtype=int)
    audit = np.zeros(4, dtype=int)
    for person, x, y, _, checks, _ in transfer.rows(target, pairs):
        nights[person] += 1
        audit += checks
        predictions = {k: linear.predict(x[:, cols], models[k]) for k, cols in linear.GROUPS.items()}
        for k, pred in predictions.items():
            np.add.at(totals[k], (y, pred), 1)
        counts, confusion, table = night(y, x[:, -1], checks[0], predictions["eeg"], predictions["combined"])
        joint[person] += counts
        matrices += confusion
        transitions += table
    ensure((nights == 2).all() and dict(zip(("epochs", "unknown", "movement", "amplitude"),
           audit.tolist())) == reference["audit"], "Changed target inventory")
    reconcile(reference, joint, matrices, transitions, totals)
    groups = {}
    for i, key in enumerate(GROUPS):
        counts = joint[:, i].sum(axis=(0, 1))
        groups[key] = dict(epochs=int(counts.sum()), paired=dict(zip(FIELDS, counts.tolist())),
                           confusion={k: matrices[i, j].tolist() for j, k in enumerate(METHODS)})
    return dict(schema="cerebro-sleep-transitions-v1", protocol=PROTOCOL, parent=reference["plan"],
                index=reference["index"], features=reference["sourceFeatures"], source=reference["attribution"],
                doi=reference["doi"], license=reference["license"], stages=reference["stages"],
                people=22, nights=44, epochs=int(joint.sum()), groups=groups, checks=validation,
                order=list(FIELDS), transitions=transitions.tolist(), effects=paired_effects(joint),
                bootstrap=dict(draws=DRAWS, seed=SEED, unit="participant"),
                limits="Secondary analysis. Reference labels define changes. Gaps are unpaired. "
                       "Results depend on stage mix, fixed models and pooled treatment nights.")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("training", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(run(args.training, args.target), sort_keys=True, allow_nan=False, indent=2))
    except Exception:
        sys.exit("No report. Verify pinned inputs, both EDF readers and the original scoring agreement.")
