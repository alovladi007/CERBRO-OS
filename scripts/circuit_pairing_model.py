"""Full return-inclusive probability kernels for one undirected graph.

The caller sets the numerical thread caps before importing NumPy. No cohort,
session, or statistical assumptions enter these calculations.
"""
import math

import numpy as np


TIMES = (0., .25, 1., 4., 16.)
ORDER = 96
TOL = 1e-10


def _require(ok, message):
    if not ok:
        raise ValueError(message)


def _error(actual, expected, message):
    difference = float(np.max(np.abs(actual - expected)))
    _require(difference <= TOL, message)
    return difference


def _poisson(edges, n):
    """Sum exp(-t) times t**j/j! times P**j, sharing powers across times."""
    weights = np.zeros((n, n))
    i, j = np.triu_indices(n, 1)
    weights[i, j] = weights[j, i] = np.maximum(edges, 0.)
    degrees = weights.sum(axis=0)
    _require(np.isfinite(degrees).all(), "Nonfinite degree")
    active = np.flatnonzero(degrees)
    # The series for an absorbing state sums analytically to one at every time.
    result = np.broadcast_to(np.eye(n), (len(TIMES), n, n)).copy()
    if active.size:
        transition = weights[np.ix_(active, active)] / degrees[active]
        _error(transition.sum(axis=0), 1., "Transition mass")
        times = np.asarray(TIMES)
        coefficient = np.exp(-times)
        power = np.eye(len(active))
        total = coefficient[:, None, None] * power
        for order in range(1, ORDER + 1):
            power = power @ transition
            coefficient *= times / order
            total += coefficient[:, None, None] * power
        result[:, active[:, None], active] = total
    return result, degrees == 0


def _spectral(edges, n):
    """Reconstruct the graph independently, then use P = sqrt(D) S inv(sqrt(D))."""
    graph = np.zeros((n, n))
    k = 0
    for row in range(n - 1):
        for column in range(row + 1, n):
            if edges[k] > 0:
                graph[row, column] = graph[column, row] = edges[k]
            k += 1
    degrees = np.array([math.fsum(row) for row in graph])
    indices = np.flatnonzero(degrees > 0)
    reference = np.zeros((len(TIMES), n, n))
    isolated = np.flatnonzero(degrees == 0)
    reference[:, isolated, isolated] = 1.
    if indices.size:
        scale = np.sqrt(degrees[indices])
        symmetric = graph[np.ix_(indices, indices)] / np.outer(scale, scale)
        values, basis = np.linalg.eigh(symmetric)
        _require(np.max(np.abs(values)) <= 1. + TOL, "Invalid transition spectrum")
        _error((basis * values) @ basis.T, symmetric, "Spectral reconstruction")
        for i, time in enumerate(TIMES):
            matrix = (basis * np.exp(time * (values - 1.))) @ basis.T
            reference[i][np.ix_(indices, indices)] = matrix * scale[:, None] / scale
    return reference, degrees == 0


def kernels(edges, n=68):
    """Return [time, destination, source], isolate count, solver and series mass errors.

    edges is the strict upper triangle in row order, one finite float64 per
    unordered pair. No clipping of probabilities or mass correction is applied.
    """
    _require(type(n) is int and n >= 1, "Invalid graph order")
    _require(type(edges) is np.ndarray and edges.shape == (n * (n - 1) // 2,)
             and edges.dtype == np.float64 and np.isfinite(edges).all(), "Invalid graph edges")
    try:
        with np.errstate(divide="raise", over="raise", invalid="raise", under="ignore"):
            result, isolated = _poisson(edges, n)
            reference, spectral_isolated = _spectral(edges, n)
    except (FloatingPointError, OverflowError, np.linalg.LinAlgError) as exc:
        raise ValueError("Diffusion calculation failed") from exc
    _require(np.array_equal(isolated, spectral_isolated), "Isolation mismatch")
    _require(result.shape == reference.shape == (len(TIMES), n, n), "Wrong kernel dimensions")
    _require(np.isfinite(result).all() and result.min() >= 0, "Invalid series probability")
    _require(np.isfinite(reference).all() and reference.min() >= -TOL, "Invalid spectral probability")
    identity = np.eye(n)
    _require(np.array_equal(result[0], identity), "Time zero is not the identity")
    _error(reference[0], identity, "Spectral time zero")
    if isolated.any():
        _require(np.all(result[:, :, isolated] == identity[:, isolated])
                 and np.all(result[:, isolated, :] == identity[isolated, :]), "Absorption failure")
    mass = _error(result.sum(axis=1), 1., "Series mass")
    _error(reference.sum(axis=1), 1., "Spectral mass")
    error = _error(result, reference, "Diffusion solver disagreement")
    return result, int(isolated.sum()), error, mass


def controls():
    """Check independent closed forms, including a nonuniform walk and absorption."""
    _require(TIMES == (0., .25, 1., 4., 16.) and ORDER == 96 and TOL == 1e-10,
             "Unexpected diffusion settings")
    empty, count, error, mass = kernels(np.array([0., -1., -2.]), 3)
    _require(count == 3 and error == mass == 0. and np.all(empty == np.eye(3)), "Empty graph")
    # The walk alternates between node 2 and one of two leaves, with leaf
    # probabilities 1/4 and 3/4. Node 1 has no positive incident weight.
    walk, count, _, _ = kernels(np.array([-1., 2., 0., -3., 0., 6.]), 4)
    _require(count == 1, "Generated isolate count")
    for i, time in enumerate(TIMES):
        odd = -math.expm1(-2 * time) / 2
        even = 1 - odd
        stay = math.exp(-time)
        expected = np.eye(4)
        expected[:, 2] = [odd / 4, 0., even, 3 * odd / 4]
        for leaf in (0, 3):
            expected[:, leaf] = [(even - stay) / 4, 0., odd, 3 * (even - stay) / 4]
            expected[leaf, leaf] += stay
        _error(walk[i], expected, "Generated weighted walk")
        if time >= 1:
            _error(walk[i], np.linalg.matrix_power(walk[i - 1], 4), "Generated semigroup")
    return True
