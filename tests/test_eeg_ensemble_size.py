"""Generated controls for the complete-start Brier calculation."""
from itertools import combinations
import math
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

if __name__ == "__main__":
    for key in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS",
                "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[key] = "1"

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_ensemble_size as ensemble


def brute(probabilities, labels, owners):
    """Average raw scores of each admissible subset, without making start means."""
    result = []
    for size in (1, 2, 5, 10):
        trial = []
        for t, label in enumerate(labels):
            losses = []
            for subset in combinations(range(10), size):
                prediction = math.fsum(probabilities[10 * f + j, t] for f in range(5)
                                       for j in subset) / (5 * size)
                losses.append((prediction - int(label)) ** 2)
            trial.append(math.fsum(losses) / len(losses))
        result.append([math.fsum(loss for i, loss in enumerate(trial) if owners[i] == person) /
                       int((owners == person).sum()) for person in range(int(owners.max()) + 1)])
    return np.array(result)


class EnsembleControls(unittest.TestCase):
    def test_exact_finite_population_correction_and_subset_counts(self):
        self.assertEqual(ensemble.SIZES, (1, 2, 5, 10))
        self.assertEqual(ensemble.TOL, 1e-12)
        for k, count in ((1, 10), (2, 45), (5, 252), (10, 1)):
            rows = ensemble._subsets(k)
            self.assertEqual(rows.shape, (count, 10))
            self.assertEqual({tuple(np.flatnonzero(row)) for row in rows}, set(combinations(range(10), k)))
        # Five perfect and five always-wrong starts. A single start has loss
        # 1/2, while using all starts predicts exactly 1/2 on every trial.
        y, ids = np.array([0., 1.]), np.array([0, 0])
        p = np.tile(np.repeat([y, 1 - y], 5, axis=0), (5, 1))
        result, error = ensemble.audit(p, y, ids)
        np.testing.assert_allclose(result[:, 0], [.5, 13 / 36, 5 / 18, .25], rtol=0, atol=1e-15)
        self.assertLess(error, 1e-14)
        # Transposing the fold/start layout keeps the overall mean but changes
        # the selectable units. The expected loss for k=1 must change.
        other = p.reshape(5, 10, 2).transpose(1, 0, 2).reshape(50, 2)
        transposed, _ = ensemble.audit(other, y, ids)
        self.assertLess(transposed[0, 0], result[0, 0])
        self.assertAlmostEqual(transposed[-1, 0], result[-1, 0], delta=1e-15)

    def test_fold_differences_do_not_create_start_variance(self):
        y, ids = np.array([0, 1], dtype=bool), np.zeros(2, dtype=np.uint8)
        p = np.repeat(np.arange(5.) / 4, 10)[:, None] * np.ones((1, 2))
        result, error = ensemble.audit(p, y, ids)
        np.testing.assert_array_equal(result, np.full((4, 1), .25))
        self.assertLessEqual(error, 1e-12)

    def test_unbalanced_support_and_per_person_output(self):
        y = np.array([1, 0, 1, 0, 0, 0, 0, 0, 0, 0], dtype=np.int8)
        ids = np.array([1, 0, 0, 1, 1, 1, 1, 1, 1, 1], dtype=np.uint64)
        p = np.broadcast_to(np.where(ids == 0, 1. - y, y), (50, len(y)))
        result, error = ensemble.audit(p, y, ids)
        self.assertIs(type(error), float)
        self.assertEqual(error, 0.)
        self.assertEqual(result.dtype, np.float64)
        np.testing.assert_array_equal(result, np.tile([1., 0.], (4, 1)))
        # Demonstrate the difference on this fixture only. The operator returns
        # both columns so that no across-person weighting rule is imposed.
        self.assertEqual(result[0].mean(), .5)
        self.assertEqual(result[0, ids].mean(), .2)
        fractional = np.full(p.shape, .125)
        result, _ = ensemble.audit(fractional, y, ids)
        positive, negative = .875**2, .125**2
        np.testing.assert_array_equal(result, np.tile([(positive + negative) / 2,
                                                       (positive + 7 * negative) / 8], (4, 1)))

    def test_all_raw_fold_subsets_repeated_owners_and_permutations(self):
        rng = np.random.default_rng(49021)
        ids = np.array([0, 1, 2, 0, 2, 2, 1, 2, 2, 1, 1, 2])
        y = np.array([1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0])
        p = rng.random((50, len(y) * 2))[:, ::2]
        for x in (p, y, ids):
            x.flags.writeable = False
        result, error = ensemble.audit(p, y, ids)
        np.testing.assert_allclose(result, brute(p, y, ids), rtol=0, atol=1e-15)
        self.assertTrue(np.all(np.diff(result, axis=0) <= 0))
        self.assertTrue(0 <= error <= 1e-12)
        perm = rng.permutation(len(y))
        folds, starts = rng.permutation(5), rng.permutation(10)
        rows = (folds[:, None] * 10 + starts).ravel()
        other, _ = ensemble.audit(p[rows][:, perm], y[perm], 2 - ids[perm])
        np.testing.assert_allclose(other[:, ::-1], result, rtol=0, atol=1e-15)

    def test_complete_support_can_span_batches(self):
        n = 2 * ensemble._BATCH + 3
        p = np.random.default_rng(3017).random((50, n))
        ids = np.arange(n) % 3
        y = (np.arange(n) >= n - 3).astype(np.int32)
        result, error = ensemble.audit(p, y, ids)
        with patch.object(ensemble, "_BATCH", 13):
            smaller, other_error = ensemble.audit(p, y, ids)
        self.assertLessEqual(max(error, other_error), 1e-12)
        np.testing.assert_allclose(smaller, result, rtol=0, atol=1e-14)
        full = np.square(p.mean(axis=0) - y)
        np.testing.assert_allclose(result[-1], [full[ids == i].mean() for i in range(3)], rtol=0, atol=1e-14)

    def test_refuse_invalid_shapes_probabilities_support_and_owners(self):
        p = np.full((50, 6), .5)
        y = np.array([0, 1, 0, 1, 0, 1])
        ids = np.repeat(np.arange(3), 2)
        for invalid in (p.T, p[:49], p[:, :-1], p[None], p.tolist(), p.astype(np.float32),
                        p.astype(int), p.astype(complex), p.astype(object)):
            with self.assertRaises(ValueError):
                ensemble.audit(invalid, y, ids)
        for value in (-1e-15, 1. + 1e-15, math.nan, math.inf, -math.inf):
            bad = p.copy()
            bad[-1, -1] = value
            with self.assertRaises(ValueError):
                ensemble.audit(bad, y, ids)
        for invalid in (y[:-1], y[None], y.tolist(), y.astype(str), y.astype(object),
                        y.astype(complex), np.array([1, 1, 0, 1, 0, 1]),
                        *(np.array([0, 1, 0, 1, 0, v]) for v in (-1, 2, .5, math.nan, math.inf))):
            with self.assertRaises(ValueError):
                ensemble.audit(p, invalid, ids)
        for invalid in (ids[:-1], ids[:, None], ids.tolist(), ids.astype(float), ids.astype(bool),
                        ids + 1, ids - 1, np.array([0, 0, 2, 2, 2, 2]),
                        np.array([0, 1, 0, 1, 0, 1]), np.full(6, 2**64 - 1, dtype=np.uint64)):
            with self.assertRaises(ValueError):
                ensemble.audit(p, y, invalid)
        with self.assertRaises(ValueError):
            ensemble.audit(p[:, :0], y[:0], ids[:0])

    def test_check_each_trial_before_averaging_and_report_maximum(self):
        p, y, ids = np.full((50, 2), .5), np.array([0, 1]), np.array([0, 0])
        real = ensemble._trial_losses
        for which, delta in ((0, 2e-12), (1, 2e-12), (2, 2e-12), (2, 2**-42)):
            def changed(block, labels):
                arrays = real(block, labels)
                arrays[which].reshape(-1)[:2] += [delta, -delta]
                return arrays

            with patch.object(ensemble, "_trial_losses", changed):
                if delta > 1e-12:
                    with self.assertRaisesRegex(ValueError, "disagrees"):
                        ensemble.audit(p, y, ids)
                else:
                    result, error = ensemble.audit(p, y, ids)
                    self.assertEqual(error, delta)
                    np.testing.assert_array_equal(result, np.full((4, 1), .25))


if __name__ == "__main__":
    unittest.main()
