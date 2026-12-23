"""Paired bootstrap math on small synthetic grids."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import run_refits as rr


class PairedPositions(unittest.TestCase):
    def test_paired_contrasts_match_fixed_scorer_for_every_participant_draw(self):
        rng = np.random.default_rng(22)
        grid = rng.random((3, 3, 2, 5))
        values = rr.contrasts(grid)
        self.assertEqual(values.shape, (5, 5))
        for sample in (np.arange(5), np.array([1, 1, 3, 2, 1]), np.array([4]*5)):
            expected = rr.rt.contrast(grid[..., sample], np.arange(5)[None])
            for key, value in zip(rr.KEYS, values[:, sample].mean(axis=1)):
                entry = expected[key]
                self.assertAlmostEqual(entry.get("change", entry)["mean"], value)
        np.testing.assert_allclose(values[2], values[1]-values[0])
        np.testing.assert_allclose(values[2], values[3]-values[4])

    def test_diagonal_uses_relative_positions(self):
        grid = np.zeros((3, 3, 2, 2))
        grid[0, 0, 0] = [.6, .3]
        grid[1, 2, 1] = [.3, .9]
        actual = rr.contrasts(grid)
        np.testing.assert_allclose(actual[0], [.2, .1])
        np.testing.assert_allclose(actual[1], [-.05, -.15])
        np.testing.assert_allclose(actual[2], [-.25, -.25])


if __name__ == "__main__":
    unittest.main()
