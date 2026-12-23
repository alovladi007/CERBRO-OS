"""Synthetic checks only, no human trials."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import history_balance as hb


class BalancedFit(unittest.TestCase):
    def test_mass_and_bad_history(self):
        y = np.array([-1, 1, -1, -1, 1, 1, 1, 1])
        prev = np.array([0, 0, -1, 1, -1, -1, -1, 1])
        w, info = hb.balance(y, prev)
        np.testing.assert_allclose(w, [1, 1, 1.5, 1.5, .5, .5, .5, 1.5])
        self.assertEqual(info["counts"]["switch"], [1, 3])
        self.assertAlmostEqual(w.sum(), len(y))
        self.assertLess(info["effective"], len(y))
        with self.assertRaises(ValueError):
            hb.balance(y[:-1], prev[:-1])
        with self.assertRaises(ValueError):
            hb.balance(y, prev*2)

    def test_integer_masses_equal_literal_replication(self):
        rng = np.random.default_rng(1777)
        raw = rng.normal(size=(140, 3, 10, 16))
        cov = raw @ raw.swapaxes(-2, -1)
        x, test = cov[:100], cov[100:]
        y = np.tile([-1., 1.], 50)
        w = rng.integers(1, 5, size=len(y))
        expected = hb.eeg.decode(np.repeat(x, w, axis=0), np.repeat(y, w), test)
        for independent in (True, False):
            actual = hb.spatial(x, y, w, test, independent)
            np.testing.assert_array_equal(expected, actual)
            # Predictions are independent of the other held-out observations.
            alone = hb.spatial(x, y, w, test[:4], independent)
            np.testing.assert_array_equal(alone, actual[:4])
        with self.assertRaises(ValueError):
            hb.spatial(x, y, -w, test)

    def test_disjoint_runs(self):
        people = [[dict(run=i) for i in (4, 8, 12)] for _ in range(5)]
        for run in (4, 8, 12):
            train, held = (hb.restrict(people, run, t) for t in (True, False))
            for a, b in zip(train, held):
                self.assertEqual(len(a), 2)
                self.assertTrue(all(row["run"] != run for row in a))
                self.assertEqual(b, [dict(run=run)])

    def test_replay_checks_structure_and_values(self):
        self.assertTrue(hb.matches({"a": [1., 3]}, {"a": [1.+1e-14, 3]}))
        for value in ({"a": [True, 3]}, {"b": [1., 3]}, {"a": [1.01, 3]}, {"a": [1.]}):
            self.assertFalse(hb.matches(value, {"a": [1., 3]}))


if __name__ == "__main__":
    unittest.main()
