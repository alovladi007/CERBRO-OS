"""Offline tests with synthetic fixtures. No data downloads required."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from scipy.signal import periodogram

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import graz_b_input as inp
import graz_b as g


class CalibrationTest(unittest.TestCase):
    def test_power_matches_scipy(self):
        x = np.random.default_rng(2).normal(size=(500, 3))
        f, psd = periodogram(x, 250, "hann", axis=0)
        ref = [np.log10(psd[(f >= a) & (f < b)].sum(axis=0)*.5) for a,b in inp.BANDS]
        np.testing.assert_allclose(inp.power(x), ref, rtol=0, atol=1e-12)

    def test_screening_and_no_eye_predictors(self):
        x = np.random.default_rng(42).normal(size=(6300, 6))
        b = dict(X=x, trial=np.arange(1, 7501, 1500), y=[1, 2, 2, 1, 1], fs=250,
                 classes=["left hand", "right hand"], artifacts=[0, 0, 1, 0, 0])
        x[4500, 0] = np.nan
        a = inp.extract(b, 2)
        self.assertEqual(a["audit"], dict(session=2, samples=18900, trials=5, retained=2,
                                         incomplete=1, nonfinite=1, flagged=1))
        x[:, 3:] = np.nan
        self.assertEqual(a, inp.extract(b, 2))
        b["trial"][1] = 0
        with self.assertRaises(ValueError):
            inp.extract(b, 2)

    def test_evaluation_never_enters_plans(self):
        sessions = [[i]*100 for i in range(1, 6)]
        plans = g.plans(sessions)
        self.assertEqual(list(map(len, plans)), [200, 220, 240, 280, 300, 100])
        self.assertEqual(plans, g.plans(sessions[:3]+[[], []]))
        self.assertEqual(plans[1], [1]*100+[2]*100+[3]*20)

    def test_test_distribution_cannot_change_existing_decisions(self):
        x = np.arange(20).reshape(10, 2)
        y = np.array([-1]*5+[1]*5)
        before = g.predict(x, y, x)
        np.testing.assert_array_equal(before, y)
        np.testing.assert_array_equal(before, g.predict(x, y, np.vstack([x, [1e8, -1e9]]))[:-1])

    def test_paired_counts_and_equal_participant_weight(self):
        y = np.array([-1, -1, 1, 1])
        cells = g.paired(y, np.array([-1, 1, 1, -1]), np.array([-1, -1, -1, -1]))
        self.assertEqual(cells.tolist(), [[1, 1, 0, 0], [0, 0, 1, 1]])
        scores = g.summarize(np.array([cells, [[0, 20, 0, 0], [0, 10, 0, 0]]]), np.array([[0, 1]]))
        self.assertAlmostEqual(scores["score"], .75)
        self.assertAlmostEqual(scores["change"], .5)
        self.assertEqual(scores["omitOne"], [0, 1])

    def test_restart_corruption_and_bounded_batches(self):
        with TemporaryDirectory() as d, patch.object(inp, "verify"), patch.object(inp, "acquire") as fetch:
            root = Path(d)
            for name in inp.manifest():
                (root/name).write_bytes(b"mocked")
            with patch.object(inp, "reduce_file", side_effect=OSError("interrupt")), self.assertRaises(OSError):
                inp.stage(root, limit=1)
            self.assertEqual(inp.stage(root, status=True)["verified"], 0)
            with patch.object(inp, "reduce_file", return_value=[]) as extract:
                self.assertEqual(inp.stage(root, limit=2)["remaining"], 16)
                self.assertEqual(inp.stage(root, limit=1)["verified"], 3)
                self.assertEqual(inp.stage(root, status=True)["created"], 0)
                self.assertEqual(extract.call_count, 3)
            next(root.glob("*.features")).write_bytes(b"damaged")
            with self.assertRaisesRegex(ValueError, "Corrupt"):
                inp.stage(root, fetch=True)
            fetch.assert_not_called()

    def test_pinned_input_cannot_be_replaced_silently(self):
        with TemporaryDirectory() as d, patch.object(inp, "acquire") as fetch:
            root = Path(d)
            (root/next(iter(inp.manifest()))).write_bytes(b"corrupt")
            with self.assertRaisesRegex(ValueError, "digest"):
                inp.stage(root, fetch=True)
            fetch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
