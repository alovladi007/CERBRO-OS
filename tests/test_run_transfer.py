"""Synthetic checks for paired run-position contrasts and disjoint participants."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import run_transfer as rt


class RunTransfer(unittest.TestCase):
    def test_paired_equal_position_contrast(self):
        grid = np.zeros((3, 3, 2, 2))
        grid[:] = [[.25, .5], [.375, .25]]
        for i in range(3):
            grid[i, i] += [[.125, -.125], [.25, 0]]
        draws = np.array([[0, 0], [0, 1], [1, 1]])
        result = rt.contrast(grid, draws)
        self.assertEqual(result["ordinary"]["mean"], 0)
        self.assertEqual(result["balanced"]["mean"], .125)
        self.assertEqual(result["interaction"]["interval"], [.125, .125])
        self.assertEqual(result["same"]["ordinary"], .375)
        self.assertEqual(result["other"]["change"]["mean"], -.0625)
        self.assertEqual(result["same"]["change"]["mean"], .0625)
        grid[0, 1, 0] += .125
        changed = rt.contrast(grid, draws)
        self.assertAlmostEqual(changed["ordinary"]["mean"], -.125/6)

    def test_positions_are_paired_by_order_not_run_number(self):
        a, b = rt.ct.TASKS["bilateral"].values()
        self.assertTrue(set(a).isdisjoint(b))
        grid = np.zeros((3, 3, 2, 4))
        grid[np.arange(3), np.arange(3)] = 1
        self.assertEqual(rt.contrast(grid, np.array([[0, 1, 2, 3]]))["ordinary"]["mean"], 1)
        for bad in (grid[:2], grid*np.nan, grid*2):
            with self.assertRaises(ValueError):
                rt.contrast(bad, np.array([[0, 1, 2, 3]]))

    def test_scores_do_not_pool_people_or_instructions(self):
        people = [[{"label": x} for x in v] for v in ([-1, 1], [-1, -1, -1, 1])]
        pred = np.array([[-1, 1, 1, 1, 1, -1], [-1, -1, -1, -1, -1, -1]])
        scores, cells = rt.score(people, pred)
        np.testing.assert_array_equal(scores, [[1, 0], [.5, .5]])
        self.assertEqual(cells, [[1, 3, 0, 0], [0, 0, 1, 1]])
        with self.assertRaises(ValueError):
            rt.score(people, pred[:, :-1])

    def test_unpaired_order_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unpaired"):
            rt.ht.verify_groups({"execution": {"a": [], "b": []}, "imagery": {"b": [], "a": []}})


if __name__ == "__main__":
    unittest.main()
