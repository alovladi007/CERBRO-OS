"""Generated fixtures only. Verify masks, units, folds and exclusions."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import masked_eeg as m


class MaskedEEG(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(512)

    def test_only_one_cell_changes_when_raw_target_changes(self):
        raw = self.rng.normal(size=(10, 320))
        expected = m.tokens(raw)
        raw[5, 160:240] *= 2
        actual = m.tokens(raw)
        expected[5, 2] += np.log(2)
        np.testing.assert_allclose(actual, expected, rtol=0, atol=1e-14)
        self.assertTrue(np.isfinite(m.tokens(np.zeros((10, 320)))).all())
        for bad in [raw[:, :-1], raw[:-1], raw*np.nan]:
            with self.assertRaises(ValueError):
                m.tokens(bad)

    def test_whole_sensor_and_patch_visibility(self):
        x = self.rng.normal(size=(100, 10, 4))
        for method, width in zip(m.METHODS, (0, 9, 3, 12)):
            original = m.context(x, 5, 1, method)
            self.assertEqual(original.shape, (len(x), width))
            edited = x.copy()
            edited[:, 5, 1] += 100
            if method == "sensors":
                edited[:, 5, :] += 100
            if method == "times":
                edited[:, :5, :] += 100
                edited[:, 6:, :] += 100
            np.testing.assert_array_equal(original, m.context(edited, 5, 1, method))

    def test_held_features_and_outcomes_do_not_affect_fit(self):
        x = self.rng.normal(size=(40, 4))
        x[:, 1] = 4
        y = x[:, 0]*3 - 2
        train = np.arange(40)%5 != 0
        initial = m.predict(x, y, train)
        x[0, :] = 1e7
        y[~train] += 1e9
        np.testing.assert_allclose(initial[1:], m.predict(x, y, train)[1:])

    def test_person_weighting_and_independent_solvers(self):
        ids = np.repeat(np.arange(10), np.arange(1, 11))
        x = self.rng.normal(size=(len(ids), 10, 4))
        x[:, 0] = x[:, 5] = x[:, 1]
        scores = m.evaluate(x, ids)
        expected = []
        for person in np.unique(ids):
            center = x[ids%5 != person%5, 1].mean(axis=0)
            expected.append(np.square(x[ids == person, 1]-center).mean())
        self.assertAlmostEqual(scores["mean"]["mse"], np.mean(expected))
        self.assertGreater(scores["sensors"]["reduction"], .99)
        self.assertEqual(scores["mean"]["foldRange"], [0., 0.])
        for invalid in [ids+1, ids[:-1], ids.astype(float), ids%4]:
            with self.assertRaises(ValueError):
                m.evaluate(x, invalid)
        with self.assertRaises(ValueError):
            m.evaluate(np.ones_like(x), ids)
