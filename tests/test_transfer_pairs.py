"""Synthetic EEG pairs. The original recordings stay outside the repository."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import transfer_pairs as paired


class Transfer(unittest.TestCase):
    def test_all_cells_for_two_hands(self):
        y = np.repeat([-1, 1], 4)
        first = np.tile([1, -1, 1, -1], 2)*y
        second = np.tile([1, 1, -1, -1], 2)*y
        people = np.zeros(8, dtype=int)
        np.testing.assert_array_equal(paired.cells(y, first, second, people, 1), np.ones((1, 2, 4)))
        for wrong in (first[:-1], np.zeros(8), np.full(8, np.nan)):
            with self.assertRaises(ValueError):
                paired.cells(y, wrong, second, people, 1)
        with self.assertRaises(ValueError):
            paired.cells(y, first, second, (y > 0).astype(int), 2)

    def test_longer_series_does_not_get_more_weight_in_balanced_change(self):
        hist = np.array([[[0, 4, 0, 0], [0, 8, 0, 0]], [[0, 0, 1, 0], [0, 0, 1, 0]]])
        sample = np.array([[0, 0], [0, 1], [1, 1]])
        weights = np.array([[2, 0], [1, 1], [0, 2]])
        out = paired.summarize(hist, sample, weights)
        self.assertEqual(out["changed"]["value"], 1)
        self.assertAlmostEqual(out["balanced"]["value"], 0)
        self.assertAlmostEqual(out["pooled"]["value"], 10/14)
        np.testing.assert_allclose(out["balanced"]["bootstrap95"], [-.95, .95])
        with self.assertRaises(AssertionError):
            paired.summarize(hist, sample, weights[::-1])
        with self.assertRaises(ValueError):
            paired.summarize(-hist, sample, weights)

    def test_two_solvers_reject_single_changed_prediction_and_marginal_drift(self):
        rng = np.random.default_rng(6140)
        def person(n):
            rows = []
            for i in range(n):
                x = rng.normal(size=(3, 10, 12))
                cov = x @ x.transpose(0, 2, 1)
                cov = cov / np.trace(cov, axis1=1, axis2=2)[:, None, None]
                rows.append(dict(label=(-1)**i, pre=rng.normal(size=3), post=rng.normal(size=3),
                                 sequence=rng.normal(size=2), spatial=cov, earlySpatial=cov[::-1],
                                 private="never export"))
            return rows
        training = [person(20) for _ in range(10)]
        test = [person(11+i) for i in range(9)]
        ref = paired.study.summarize(paired.study.assess(training, test))
        report = paired.cohort(training, test, ref)
        self.assertNotIn("never export", str(report))
        self.assertEqual(report["trials"], 135)
        self.assertEqual(set(report["comparisons"]), set(paired.COMPARISONS))
        original = paired.independent.independent_decode
        def changed(*args):
            out = original(*args)
            out[0] *= -1
            return out
        with patch.object(paired.independent, "independent_decode", changed):
            with self.assertRaisesRegex(ValueError, "Decoder disagreement"):
                paired.cohort(training, test, ref)
        ref["models"]["spatial"]["confusion"][0][1] += 1
        with self.assertRaises(ValueError):
            paired.cohort(training, test, ref)

    def test_reference_sums_and_all_published_model_margins(self):
        report = paired.read_module("transfer-pairs-evidence.mjs", "transferPairs")
        ref = paired.reference()
        for group, key in (("source", "sourceTest"), ("external", "external")):
            cohort, models = report["cohorts"][group], ref[key]["models"]
            self.assertEqual(cohort["trials"], ref[key]["trials"])
            for name, (a, b) in paired.COMPARISONS.items():
                data = cohort["comparisons"][name]
                n = cohort["trials"]
                for i, row in enumerate(data["rows"]):
                    self.assertEqual(sum(row.values()), sum(models[a]["confusion"][i]))
                    for method, field in ((a, "lost"), (b, "corrected")):
                        self.assertEqual(row["bothCorrect"]+row[field], models[method]["confusion"][i][i])
                net = sum(r["corrected"]-r["lost"] for r in data["rows"])
                self.assertEqual(data["pooled"]["value"], net/n)
                self.assertAlmostEqual(data["balanced"]["value"],
                    models[b]["balancedAccuracy"]-models[a]["balancedAccuracy"])

    def test_frozen_script_and_input_pins(self):
        self.assertEqual(paired.reference()["sourceTraining"], {"people": 60, "trials": 2692})
        with self.assertRaises(ValueError):
            paired.compare({"x": 1, "ids": []}, {"x": 1})
