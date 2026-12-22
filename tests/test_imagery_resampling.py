"""Numerical checks for the simulation stability diagnostic."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import imagery_resampling as mc


class Resampling(unittest.TestCase):
    def test_every_draw_has_expected_score_on_constant_input(self):
        table = np.array([[5, 1, 1, 3]]*20)
        out = mc.repeat(np.zeros(20), table, 4, 80)
        self.assertEqual(out["balanced"], out["pooled"])
        self.assertEqual(out["pooled"]["includeZero"], 4)
        self.assertEqual(out["pooled"]["bootstrap95"], [0., 0.])

    def test_blocks_use_a_continuing_stream_with_fixed_cluster_weights(self):
        delta = np.array([1., -.5, 0.])
        tables = np.array([[0, 4, 0, 0], [0, 0, 1, 1], [1, 0, 0, 0]])
        out = mc.repeat(delta, tables, 6, 50)
        ids = np.random.default_rng(20261221).integers(3, size=(6, 50, 3))
        values = tables[ids].sum(axis=2)
        pooled = (values[:, :, 1]-values[:, :, 2])/values.sum(axis=2)
        for name, draws in [("balanced", delta[ids].mean(axis=2)), ("pooled", pooled)]:
            lower, upper = np.quantile(draws, [.025, .975], axis=1)
            np.testing.assert_allclose(out[name]["bootstrap95"], np.quantile(draws, [.025, .975]))
            np.testing.assert_allclose(out[name]["lowerRange"], [lower.min(), lower.max()])
            self.assertEqual(out[name]["includeZero"], int(((lower <= 0) & (upper >= 0)).sum()))
        self.assertAlmostEqual(out["balanced"]["value"], 1/6)
        self.assertAlmostEqual(out["pooled"]["value"], 3/7)

    def test_invalid_inputs_and_evidence_shape(self):
        for v in (np.array([np.nan, 0]), np.array([1]), np.zeros((2, 2))):
            with self.assertRaises(ValueError):
                mc.percentiles(v)
        for wrong in (np.zeros((3, 4), int), np.ones((3, 4)), -np.ones((3, 4), int)):
            with self.assertRaises(ValueError):
                mc.repeat(np.ones(3), wrong)
        report = mc.module("imagery-resampling-evidence.mjs", "stability")
        self.assertEqual(report["blocks"]*report["perBlock"], 1000000)
        self.assertEqual(report["participants"], 43)
        for name, item in report["estimates"].items():
            self.assertLessEqual(item["includeZero"], report["blocks"])
            self.assertLess(item["lowerRange"][0], 0)
            self.assertGreater(item["lowerRange"][1], 0)
            for value, interval in zip(item["bootstrap95"], [item["lowerRange"], item["upperRange"]]):
                self.assertTrue(interval[0] <= value <= interval[1])
