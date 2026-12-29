"""Per-person Brier losses averaged over subsets of complete five-fold starts.

Set numerical thread caps before importing NumPy. Only the caller knows how to
weight people or which cohort supplied these arrays.
"""
from itertools import combinations
import math

import numpy as np


SIZES = (1, 2, 5, 10)
TOL = 1e-12
_FOLDS, _STARTS, _BATCH = 5, 10, 256


def _require(ok, reason):
    if not ok:
        raise ValueError(reason)


def _bounded(values):
    _require(np.isfinite(values).all() and values.min() >= 0 and values.max() <= 1,
             "Invalid probability or Brier loss")


def _difference(actual, expected):
    _require(actual.shape == expected.shape, "Incompatible numerical shapes")
    error = float(np.max(np.abs(actual - expected)))
    _require(error <= TOL, "Independent calculation disagrees")
    return error


def _subsets(size):
    """One row per unordered choice, each start counted at most once."""
    indices = tuple(combinations(range(_STARTS), size))
    _require(len(indices) == math.comb(_STARTS, size), "Incomplete subset enumeration")
    membership = np.zeros((len(indices), _STARTS))
    membership[np.arange(len(indices))[:, None], np.asarray(indices)] = 1
    _require((membership.sum(axis=1) == size).all() and
             (membership.sum(axis=0) == math.comb(_STARTS - 1, size - 1)).all(),
             "Unbalanced subset enumeration")
    return membership


def _trial_losses(block, labels):
    starts = np.stack([block[j::_STARTS].mean(axis=0) for j in range(_STARTS)])
    mean = starts.mean(axis=0)
    variance = starts.var(axis=0, ddof=0)
    base = np.square(mean - labels)
    expected = np.stack([base + variance * ((_STARTS - k) / ((_STARTS - 1) * k)) for k in SIZES])
    return starts, mean, expected


def _verify(block, labels, starts, mean, expected, choices):
    """Read each trial as five rows, then enumerate without using its variance."""
    # Summing across each set of five independently catches start-major indexing.
    by_start = np.array([[math.fsum(column) / _FOLDS
                          for column in zip(*trial.reshape(_FOLDS, _STARTS))]
                         for trial in block.T]).T
    direct = np.array([math.fsum(trial) / len(trial) for trial in block.T])
    for values in (starts, mean, expected, by_start, direct):
        _bounded(values)
    error = max(_difference(starts, by_start), _difference(mean, direct))
    enumerated = np.empty_like(expected)
    for i, (size, membership) in enumerate(zip(SIZES, choices, strict=True)):
        # At most 252 rows by _BATCH trials. Square each subset's error *before*
        # averaging so the expectation retains between-start variation.
        means = (membership @ by_start) / size
        _bounded(means)
        error = max(error, _difference(means.mean(axis=0), direct))
        means -= labels
        np.square(means, out=means)
        enumerated[i] = means.mean(axis=0)
    _bounded(enumerated)
    return enumerated, max(error, _difference(expected, enumerated))


def audit(probabilities, labels, owners):
    """Return losses[size index, person] and the largest absolute check error.

    Row 10*f + j holds fold f, start j. The same j across all five folds
    forms one selectable start. Each trial has equal weight within its owner.
    """
    _require(all(type(x) is np.ndarray for x in (probabilities, labels, owners)), "Expected NumPy arrays")
    n = labels.size
    _require(n >= 2 and labels.shape == owners.shape == (n,) and
             probabilities.shape == (_FOLDS * _STARTS, n), "Invalid trial dimensions")
    _require(probabilities.dtype == np.float64 and labels.dtype.kind in "biuf" and
             owners.dtype.kind in "iu", "Invalid trial types")
    _require(((labels == 0) | (labels == 1)).all(), "Invalid binary labels")
    # Bound the largest index before casting or allocating by owner.
    people = int(owners.max()) + 1
    _require(owners.min() >= 0 and 1 <= people <= n // 2, "Invalid owner range")
    ids = owners.astype(np.intp, copy=False)
    support = np.bincount(2 * ids + labels.astype(np.intp), minlength=2 * people).reshape(people, 2)
    _require((support > 0).all(), "Dense owners with both labels required")
    counts = support.sum(axis=1)
    totals = np.zeros((len(SIZES), people))
    reference = np.zeros_like(totals)
    choices = tuple(map(_subsets, SIZES))
    error = 0.
    for offset in range(0, n, _BATCH):
        window = slice(offset, offset + _BATCH)
        block = probabilities[:, window]
        _bounded(block)
        y = labels[window].astype(np.float64, copy=False)
        starts, mean, expected = _trial_losses(block, y)
        enumerated, check = _verify(block, y, starts, mean, expected, choices)
        error = max(error, check)
        group = ids[window]
        for i, row in enumerate(expected):
            totals[i] += np.bincount(group, weights=row, minlength=people)
        np.add.at(reference.T, group, enumerated.T)
    losses = totals / counts
    _bounded(losses)
    return losses, max(error, _difference(losses, reference / counts))
