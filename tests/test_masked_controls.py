"""Regression checks on artificial data. No download or release files."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import masked_controls as study


class Controls(unittest.TestCase):
    def test_reference_cancels_and_pairs_share_no_sensor(self):
        rng = np.random.default_rng(104)
        raw = rng.normal(size=(10, 320))
        self.assertEqual(len(set(study.PLUS+study.MINUS)), 8)
        a = study.channels(raw)
        b = study.channels(raw+rng.normal(size=320)*10)
        self.assertGreater(abs(a[0, 0]-b[0, 0]), 1)
        np.testing.assert_allclose(a[10:], b[10:], atol=1e-13)
        raw[0] *= 10
        np.testing.assert_array_equal(a[11:], study.channels(raw)[11:])

    def test_rotation_cannot_cross_a_person_or_leave_a_trial_in_place(self):
        ids = np.repeat([0, 1, 2], [2, 3, 4])
        order = study.rotation(ids)
        np.testing.assert_array_equal(order, [1, 0, 4, 2, 3, 7, 8, 5, 6])
        with self.assertRaises(ValueError):
            study.rotation(np.append(ids, 3))

    def test_misalignment_destroys_artificial_synchrony(self):
        rng = np.random.default_rng(105)
        ids = np.repeat(np.arange(60), 5)
        x = rng.normal(size=(len(ids), 4, 4))
        x[:, 0] = x[:, 1] = x[:, 2]
        scores = study.score(x, ids, (0, 1))
        self.assertGreater(scores["aligned"]["reduction"], .99)
        self.assertLess(scores["rotated"]["reduction"], 0)
        with self.assertRaises(ValueError):
            study.score(x, ids%5, (0, 1))
