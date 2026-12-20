"""Offline selection and participant-resampling checks for equal-size calibration."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import graz_b_matched as g


class MatchedTests(unittest.TestCase):
    def test_training_sets_are_balanced_and_exclude_evaluation(self):
        y = np.tile([-1, 1], 250)
        day = np.repeat(np.arange(1, 6), 100)
        rng = np.random.default_rng(5)
        for _ in range(50):
            base, screen, feedback = g.samples(y, day, rng)
            for rows, n in zip((base, screen, feedback), (40, 80, 80)):
                self.assertEqual(len(set(rows)), n)
                self.assertEqual(y[rows].sum(), 0)
                self.assertTrue(np.all(day[rows] <= 3))
            self.assertEqual(set(screen) & set(feedback), set(base))
            self.assertTrue(np.all(day[feedback[40:]] == 3))
            self.assertTrue(np.all(day[screen] < 3))

    def test_missing_training_class_fails(self):
        with self.assertRaisesRegex(ValueError, "Insufficient"):
            g.samples(np.ones(200), np.ones(200), np.random.default_rng(1))

    def test_different_units_resampled_separately(self):
        draws = np.array([[0, 0], [1, 1]])
        r = g.contrast(np.array([[.2, .2], [-.2, -.2]]), draws)
        self.assertAlmostEqual(r["change"], 0)
        self.assertEqual(r["sampling95"], [0, 0])
        self.assertEqual((r["improved"], r["declined"]), (1, 1))
        self.assertGreater(r["participant95"][1], .1)


if __name__ == "__main__":
    unittest.main()
