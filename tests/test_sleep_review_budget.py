from fractions import Fraction
from pathlib import Path
from unittest.mock import patch
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import sleep_review_budget as study


def night(n, offset=0):
    # Both rules select the first epoch. The second selection is distinct.
    y = np.zeros(n, dtype=int)
    y[np.array([0, 1, 5, 12]) + offset] = 1
    p = np.zeros(n, dtype=int)
    picks = np.zeros((n, 2), dtype=bool)
    k = n // 10
    picks[:k, 0] = True
    picks[0, 1] = True
    picks[5:5+k-1, 1] = True
    return study.count(y, p, (np.arange(n)+.5)/n, n, picks)


def cohort():
    a = np.stack([night(21), night(32)])
    b = np.stack([night(27, 1), night(30, 1)])
    return np.stack([a]*8 + [b]*14)


class ReviewBudgetTests(unittest.TestCase):
    def test_inputs_and_original_commitments(self):
        study.references()
        with patch.dict(study.PINS, {"scripts/sleep_stage_mix.py": "0" * 64}):
            with self.assertRaisesRegex(ValueError, "pin mismatch"):
                study.references()

    def test_floor_ties_first_stage_and_disagreement(self):
        # All scores tie, so stage zero and chronological order win ties.
        scores = np.ones((29, 5))
        eeg = np.zeros(29, dtype=int)
        eeg[[12, 20, 28]] = 3
        picks = study.select(scores, eeg)
        self.assertEqual(np.flatnonzero(picks[:, 0]).tolist(), [0, 1])
        self.assertEqual(np.flatnonzero(picks[:, 1]).tolist(), [12, 20])
        eeg[:] = 0
        eeg[20] = 4
        self.assertEqual(np.flatnonzero(study.select(scores, eeg)[:, 1]).tolist(), [0, 20])

    def test_linear_scores_are_not_probabilities(self):
        scores = np.full((10, 5), -20.)
        scores[:, 3] = 80.
        scores[4, 2:] = [81., 82., 77.]
        scores[7, 1] = 78.
        picks = study.select(scores, np.full(10, 3))
        self.assertEqual(np.flatnonzero(picks[:, 0]).tolist(), [4])
        self.assertTrue(np.array_equal(picks[:, 0], picks[:, 1]))

    def test_reject_invalid_budget_and_scores(self):
        for n in [9, 2881]:
            with self.assertRaises(ValueError):
                study.select(np.zeros((n, 5)), np.zeros(n, dtype=int))
        s = np.zeros((10, 5))
        s[0, 1] = float("nan")
        with self.assertRaises(ValueError):
            study.select(s, np.zeros(10, dtype=int))
        with self.assertRaises(ValueError):
            study.select(np.zeros((10, 5)), np.full(10, 5))

    def test_solver_boundary_reversal_blocks_a_report(self):
        x = np.zeros((10, 37))
        x[0, 0] = 1
        w = np.zeros((37, 5))
        w[-1, 0] = 1
        altered = w.copy()
        altered[0, 0] = 1e-10
        predictions = {"combined": np.zeros(10, dtype=int), "eeg": np.zeros(10, dtype=int)}
        with self.assertRaisesRegex(ValueError, "different epochs"):
            study.selections(x, {"combined": [w, altered]}, predictions)

    def test_irregular_grid_and_reference_partition(self):
        y = np.array([1, 2, 1, 1, 1, 1, 1, 1, 1, 1])
        picks = np.zeros((10, 2), dtype=bool)
        picks[2, :] = True
        positions = (np.r_[0, 1, 3:11] + .5) / 11
        table = study.count(y, np.zeros(10, dtype=int), positions, 11, picks)
        self.assertEqual(table[1, 2, 1, 3], 1)
        self.assertEqual(table[2, 0, 1, 0], 1)
        self.assertEqual(table[1, 1, 1, 0], 7)
        self.assertEqual(table[:, 2].sum(), 2)
        positions[2] = positions[1]
        with self.assertRaises(ValueError):
            study.count(y, y, positions, 11, picks)

    def test_expected_review_uses_each_night_and_clustering(self):
        report = study.summarize(cohort())
        total = report["total"]
        self.assertEqual(total["epochs"], 8*53+14*57)
        self.assertEqual(total["errors"], 22*8)
        self.assertEqual(total["margin"]["selected"], 22*5)
        self.assertEqual(total["common"]["selected"], 44)
        self.assertEqual(total["margin"]["found"], 8*4+14*3)
        self.assertEqual(total["disagreement"]["found"], 8*4+14)
        self.assertEqual(total["uniform"]["expectedSelected"], 110)
        expected = 4 * (8 * (Fraction(2, 21) + Fraction(3, 32)) +
                        14 * (Fraction(2, 27) + Fraction(3, 30)))
        self.assertAlmostEqual(total["uniform"]["expectedFound"], float(expected))
        self.assertAlmostEqual(report["means"]["uniform"]["coverage"], float(expected / (22*8)))
        self.assertAlmostEqual(report["means"]["uniform"]["yield"], float(expected / (22*5)))
        diff = report["comparisons"]["disagreementMargin"]
        self.assertEqual((diff["improved"], diff["worsened"], diff["tied"]), (0, 14, 8))
        self.assertAlmostEqual(diff["difference"], -28 / (22*8))
        draws = np.random.default_rng(821).integers(22, size=(10000, 22))
        estimates = -2*(draws >= 8).sum(axis=1) / (22*8)
        np.testing.assert_allclose(diff["interval"], np.percentile(estimates, [2.5, 97.5]))
        for parts in (report["byStage"], report["byPosition"].values()):
            self.assertEqual(sum(v["errors"] for v in parts), total["errors"])
            for rule in ("margin", "disagreement"):
                self.assertEqual(sum(v[rule]["missed"] for v in parts), total[rule]["missed"])
            self.assertAlmostEqual(sum(v["uniform"]["expectedFound"] for v in parts), float(expected))

    def test_exact_ties_and_unequal_person_denominators(self):
        # All but one person have one hit among ten errors with two selected epochs per night.
        data = np.zeros((22, 2, 5, 3, 2, 4), dtype=np.int64)
        data[:, :, 0, 1, 0, 0] = 9
        data[:, :, 0, 1, 0, 3] = 1
        data[:, :, 0, 1, 1, 0] = 9
        data[:, :, 0, 1, 1, 3] = 1
        data[0, :, 0, 1, 1, 0] = 0
        data[0, :, 0, 1, 0, 0] = 18
        result = study.summarize(data)
        contrast = result["comparisons"]["marginUniform"]
        self.assertEqual(contrast["tied"], 21)
        self.assertEqual(contrast["improved"], 1)
        self.assertAlmostEqual(contrast["difference"], .9 / 22)
        self.assertAlmostEqual(result["means"]["margin"]["coverage"], (1 + 21/10) / 22)
        self.assertNotAlmostEqual(result["means"]["margin"]["coverage"], 22 / 211)

    def test_no_borrowing_between_nights_or_zero_denominators(self):
        data = cohort()
        data[0, 0, 0, 0, 0, 3] += 1
        with self.assertRaisesRegex(ValueError, "allocation"):
            study.summarize(data)
        data = cohort()
        data[0, :, :, :, 0] += data[0, :, :, :, 1]
        data[0, :, :, :, 1] = 0
        with self.assertRaisesRegex(ValueError, "Undefined"):
            study.summarize(data)


if __name__ == "__main__":
    unittest.main()
