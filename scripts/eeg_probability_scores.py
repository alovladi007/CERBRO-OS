"""Participant-weighted Brier scores for an already aligned EEG cohort.

Each probability is for label 1. All trials of a participant together have
weight 1/n, regardless of the balance between that person's labels. Only
aggregate calibration bins, scores and paired contrasts leave this module.
"""
from math import fsum, isfinite

import numpy as np


MODELS = ("pre", "post", "band")
TOLERANCE = 1e-12


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def _inputs(scores, labels, owners):
    _require(isinstance(scores, dict) and set(scores) == set(MODELS), "Expected pre, post and band")

    def vector(raw):
        _require(not np.ma.isMaskedArray(raw), "Masked inputs are not supported")
        array = np.asarray(raw)
        _require(array.ndim == 1 and array.size > 0, "Expected a nonempty vector")
        return array

    y, who = vector(labels), vector(owners)
    _require(y.dtype.kind in "iu" and np.all((y == 0) | (y == 1)), "Expected binary integer labels")
    # Check the upper bound before casting or allocating anything indexed by owner.
    _require(who.dtype.kind in "iu" and who.shape == y.shape and
             who.min() >= 0 and who.max() < len(y)//2, "Invalid participant indices")
    who = who.astype(np.intp, copy=False)
    sizes = np.bincount(who)
    positives = np.bincount(who[y == 1], minlength=len(sizes))
    _require(np.all((positives > 0) & (positives < sizes)),
             "Each consecutive participant index needs both labels")
    probabilities = {}
    for key in MODELS:
        p = vector(scores[key])
        _require(p.dtype.kind == "f" and p.dtype.itemsize == 8 and p.shape == y.shape and
                 np.all(np.isfinite(p)) and np.all((p >= 0) & (p <= 1)),
                 "Expected one finite float64 probability per trial")
        probabilities[key] = p
    return probabilities, y, who, sizes


def _bins(p, y, who, sizes, groups, check):
    n = len(sizes)
    # Construct each binary64 boundary by division. Multiplying p by ten
    # and truncating can put a value just below a boundary in the next bin.
    index = np.searchsorted(np.arange(1, 10) / 10, p, side="right")
    cells = 10*who + index

    def by_owner(weights=None):
        return np.bincount(cells, weights=weights, minlength=10*n).reshape(n, 10)

    counts = by_owner()
    totals = counts.sum(axis=0)
    mass = (counts / sizes[:, None]).mean(axis=0)
    forecast = (by_owner(p) / sizes[:, None]).mean(axis=0)
    observed = (by_owner(y) / sizes[:, None]).mean(axis=0)
    check(mass.sum(), 1.)

    # Independent trial-by-trial assignment and direct participant weights.
    buckets = [[] for _ in range(10)]
    for group in groups:
        weight = 1 / (n * len(group))
        for i in group:
            value = float(p[i])
            bin_id = next((j for j in range(9) if value < (j+1)/10), 9)
            _require(index[i] == bin_id, "Bin boundary disagreement")
            buckets[bin_id].append((weight, value, int(y[i])))

    result = []
    for j, rows in enumerate(buckets):
        _require(totals[j] == len(rows), "Bin count disagreement")
        weight = fsum(w for w, _, _ in rows)
        check(mass[j], weight)
        mean = rate = None
        if rows:
            mean, rate = float(forecast[j] / mass[j]), float(observed[j] / mass[j])
            check(mean, fsum(w*x for w, x, _ in rows) / weight)
            check(rate, fsum(w*z for w, _, z in rows) / weight)
        result.append(dict(trials=int(totals[j]), totalWeight=float(mass[j]),
                           meanProbability=mean, observedRate=rate))
    return result


def summarize(scores, labels, owners):
    """Return model losses and gains (alternative minus post) with paired intervals."""
    probabilities, y, who, sizes = _inputs(scores, labels, owners)
    n = len(sizes)
    groups = [[] for _ in range(n)]
    for i, owner in enumerate(who):
        groups[owner].append(i)
    maximum = 0.

    def check(a, b):
        nonlocal maximum
        gap = float(np.max(np.abs(np.asarray(a) - b)))
        _require(isfinite(gap) and gap <= TOLERANCE, "Independent probability calculation disagrees")
        maximum = max(maximum, gap)

    # Reuse exactly the same people in all models and paired contrasts.
    draws = np.random.default_rng(742).integers(n, size=(10000, n))
    counts = np.empty_like(draws)
    for i, row in enumerate(draws):
        counts[i] = np.bincount(row, minlength=n)

    def estimate(values, reference):
        check(values, reference)
        mean = float(values.mean())
        check(mean, fsum(reference)/n)
        boot = values[draws].mean(axis=1)
        replay = np.einsum("ij,j->i", counts, reference)/n
        check(boot, replay)
        interval = np.quantile(boot, [.025, .975], method="linear").tolist()
        replay.sort()
        for endpoint, q in zip(interval, (.025, .975)):
            rank = q*(len(replay)-1)
            lo = int(rank)
            fraction = rank-lo
            check(endpoint, (1-fraction)*replay[lo] + fraction*replay[lo+1])
        return mean, interval

    losses, independent, models, effects = {}, {}, {}, {}
    for key, p in probabilities.items():
        losses[key] = np.bincount(who, weights=(p-y)**2) / sizes
        independent[key] = np.array([
            fsum((float(p[i])-int(y[i]))**2 for i in group) / len(group) for group in groups])
        brier, interval = estimate(losses[key], independent[key])
        models[key] = dict(brier=brier, interval=interval, bins=_bins(p, y, who, sizes, groups, check))

    losses["neutral"] = independent["neutral"] = np.full(n, .25)
    for key in ("pre", "band", "neutral"):
        delta = losses[key] - losses["post"]
        reference = independent[key] - independent["post"]
        gain, interval = estimate(delta, reference)
        check(gain, (.25 if key == "neutral" else models[key]["brier"]) - models["post"]["brier"])
        lower, higher = int((delta > TOLERANCE).sum()), int((delta < -TOLERANCE).sum())
        _require(lower == sum(float(v) > TOLERANCE for v in reference) and
                 higher == sum(float(v) < -TOLERANCE for v in reference), "Paired tie count disagreement")
        effects[key] = dict(gain=gain, interval=interval, lower=lower, tied=n-lower-higher, higher=higher)
    return dict(models=models, effects=effects, checkMax=maximum)
