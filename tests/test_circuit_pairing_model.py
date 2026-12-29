"""Generated graph controls only, with no study inputs or file output."""
import math
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

if __name__ == "__main__":
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                 "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[name] = "1"

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import circuit_pairing_model as model


def full_edges(weights):
    return np.array([w for i, row in enumerate(weights) for w in row[i + 1:]], dtype=np.float64)


def scaled_taylor(weights, time):
    """Independent row-source expansion of the generator, then six squarings."""
    weights = np.maximum(weights, 0.)
    for i, row in enumerate(weights):
        if not row.any():
            row[i] = 1.
    identity = np.eye(len(weights))
    generator = weights / weights.sum(axis=1, keepdims=True) - identity
    step = generator * (time / 64)
    value = identity.copy()
    for i in range(20, 0, -1):
        value = identity + (value @ step) / i
    for _ in range(6):
        value = value @ value
    return value.T


class WalkControls(unittest.TestCase):
    def test_prespecified_settings_and_generated_runner(self):
        self.assertEqual(model.TIMES, (0., .25, 1., 4., 16.))
        self.assertEqual((model.ORDER, model.TOL), (96, 1e-10))
        self.assertIs(model.controls(), True)
        with patch.object(model, "ORDER", 95), self.assertRaises(ValueError):
            model.controls()

    def test_empty_singleton_and_negative_graphs_are_exact_identities(self):
        for n in (1, 2, 6, 68):
            edges = -np.arange(n * (n - 1) // 2, dtype=np.float64)
            stack, isolates, error, mass = model.kernels(edges, n)
            self.assertEqual((isolates, error, mass), (n, 0., 0.))
            np.testing.assert_array_equal(stack, np.broadcast_to(np.eye(n), (5, n, n)))

    def test_two_disconnected_pairs_and_two_isolates(self):
        weights = np.zeros((6, 6))
        weights[0, 4] = weights[4, 0] = 4.
        weights[1, 5] = weights[5, 1] = .01
        weights[1, 2] = weights[2, 1] = -1000.
        stack, isolates, _, _ = model.kernels(full_edges(weights), 6)
        self.assertEqual(isolates, 2)
        for t, p in zip(model.TIMES, stack, strict=True):
            leave = -math.expm1(-2 * t) / 2
            expected = np.eye(6)
            for i, j in ((0, 4), (1, 5)):
                expected[i, i] = expected[j, j] = 1 - leave
                expected[i, j] = expected[j, i] = leave
            np.testing.assert_allclose(p, expected, rtol=0, atol=3e-15)
            np.testing.assert_array_equal(p[expected == 0], 0.)
            np.testing.assert_array_equal(p[:, 2:4], np.eye(6)[:, 2:4])

    def test_complete_graph_in_study_dimensions_includes_return_mass(self):
        edges = np.ones(2278)
        stack, isolates, error, mass = model.kernels(edges)
        self.assertEqual(stack.shape, (5, 68, 68))
        self.assertEqual(stack.dtype, np.float64)
        self.assertEqual(isolates, 0)
        self.assertIs(type(isolates), int)
        self.assertIs(type(error), float)
        self.assertIs(type(mass), float)
        self.assertLess(error, 1e-12)
        self.assertEqual(mass, np.max(abs(stack.sum(axis=1) - 1)))
        for t, p in zip(model.TIMES, stack, strict=True):
            decay = math.exp(-t * 68 / 67)
            expected = decay * np.eye(68) + (1 - decay) / 68
            np.testing.assert_allclose(p, expected, atol=2e-14, rtol=0)

    def test_nonsymmetric_orientation_independent_generator_and_invariances(self):
        ids = np.arange(11)
        w = ((ids[:, None] + 1) * (ids + 1) % 15 - 5).astype(float)
        np.fill_diagonal(w, 0.)
        w[5] = w[:, 5] = -1.
        w[5, 5] = 0.
        edges = full_edges(w)
        edges.flags.writeable = False
        walk, count, error, mass = model.kernels(edges, len(w))
        self.assertEqual(count, 1)
        self.assertTrue((walk >= 0).all())
        self.assertLess(max(error, mass), 1e-12)
        np.testing.assert_array_equal(walk[0], np.eye(len(w)))
        self.assertFalse(np.allclose(walk[2], walk[2].T))
        degree = np.maximum(w, 0).sum(axis=0)
        for t, p in zip(model.TIMES, walk, strict=True):
            np.testing.assert_allclose(p, scaled_taylor(w, t), rtol=0, atol=5e-14)
            np.testing.assert_allclose(p * degree, (p * degree).T, rtol=0, atol=5e-14)
            np.testing.assert_allclose(p @ degree, degree, rtol=0, atol=5e-14)
        perm = [3, 8, 2, 9, 4, 10, 1, 0, 7, 5, 6]
        changed, count, _, _ = model.kernels(full_edges(2. * w[np.ix_(perm, perm)]), len(w))
        self.assertEqual(count, 1)
        np.testing.assert_allclose(changed, walk[:, perm, :][:, :, perm], rtol=0, atol=5e-15)
        np.testing.assert_array_equal(edges, full_edges(w))

    def test_only_finite_float64_strict_upper_triangle(self):
        for edges in (np.array(1.), np.ones((1, 3)), np.ones(2), np.ones(4), [1., 2., 3.],
                      np.ones(3, dtype=np.float32), np.ones(3, dtype=bool), np.ones(3, dtype=complex),
                      np.ones(3, dtype=object), np.ones(3, dtype=int), np.array([1., -np.inf, 0.]),
                      np.array([np.inf, 1., 0.]), np.array([1., 0., np.nan]), np.full(3, 1e308)):
            with self.assertRaises(ValueError):
                model.kernels(edges, 3)
        for n in (True, 0, 1., -1, None, "1"):
            with self.assertRaises(ValueError):
                model.kernels(np.empty(0), n)

    def test_independent_checks_fail_closed(self):
        edges = np.array([1., 2., 0., 3., -2., 0.])
        original, isolated = model._poisson(edges, 4)
        for name, index, change, reason in (
                ("_poisson", (1, 3, 1), -1e-15, "series probability"),
                ("_poisson", (4, 1, 2), math.nan, "series probability"),
                ("_poisson", (2, 1, 1), 1e-7, "Series mass"),
                ("_poisson", (0, 1, 1), -1e-15, "Time zero"),
                ("_poisson", (1, 3, 3), -1e-15, "Absorption"),
                ("_spectral", (2, 2, 2), 1e-7, "Spectral mass"),
                ("_spectral", (3, 2, 2), math.inf, "spectral probability")):
            altered = original.copy()
            altered[index] += change
            with patch.object(model, name, return_value=(altered, isolated)), self.assertRaisesRegex(ValueError, reason):
                model.kernels(edges, 4)
        altered = original.copy()
        altered[2, :2, 1] += [2e-10, -2e-10]  # Same mass, wrong probabilities.
        with patch.object(model, "_spectral", return_value=(altered, isolated)), \
                self.assertRaisesRegex(ValueError, "solver disagreement"):
            model.kernels(edges, 4)
        with patch.object(model, "_spectral", return_value=(original, ~isolated)), \
                self.assertRaisesRegex(ValueError, "Isolation mismatch"):
            model.kernels(edges, 4)
        with patch.object(np.linalg, "eigh", side_effect=np.linalg.LinAlgError), self.assertRaises(ValueError):
            model.kernels(edges, 4)


if __name__ == "__main__":
    unittest.main()
