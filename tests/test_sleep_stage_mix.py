import json
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import sleep_stage_mix as study


class StageMixTests(unittest.TestCase):
    def test_original_grid_gaps_and_quarter_edges(self):
        labels = np.array([0, 1, 1, 2, 2, 1, 4], dtype=np.int8)
        grid = np.array([0, 2, 3, 4, 5, 6, 7])
        combined = labels.copy()
        combined[[1, 3, 6]] = 3
        table, joint, conf, moves = study.night(labels, (grid + .5) / 8, 8, labels, combined)
        self.assertEqual(table.sum(), 7)
        self.assertEqual(table[1, 1, 2, 1], 1)  # missing predecessor
        self.assertEqual(table[2, 2, 0, 1], 1)  # new quarter, adjacent predecessor
        self.assertEqual(table[1, 3, 0, 0], 1)
        self.assertEqual(table[4, 3, 0, 1], 1)
        self.assertEqual(moves[0, 1].sum(), 0)
        self.assertEqual(moves[1, 2, 2], 1)
        np.testing.assert_array_equal(joint.sum(axis=1), [[1, 0, 2, 0], [2, 0, 0, 0], [1, 0, 1, 0]])
        self.assertEqual(conf.sum(), 14)
        # For six epochs, midpoints of positions 1 and 4 lie exactly on a quarter boundary.
        labels = np.arange(6) % 5
        table = study.night(labels, (np.arange(6) + .5) / 6, 6, labels, labels)[0]
        np.testing.assert_array_equal(table.sum(axis=(0, 2, 3)), [1, 2, 1, 2])

    def test_invalid_grid_or_stages_stop(self):
        labels = np.array([0, 1])
        for progress in ([.25, .25], [.75, .25], [.25, .751], [.25, np.nan], [.25, 1]):
            with self.assertRaises(ValueError):
                study.night(labels, np.array(progress), 2, labels, labels)
        for invalid in (np.array([-1, 0]), np.array([.5, 0]), np.array([2, 5])):
            with self.assertRaises(ValueError):
                study.night(labels, np.array([.25, .75]), 2, labels, invalid)

    def test_standardization_removes_stage_composition_artifact(self):
        # Stage 0 always scored wrong, stage 1 always correct. Stage mix is reversed.
        table = np.zeros((5, 1, 3, 2), dtype=np.int64)
        table[0, 0, :2, 1] = [9, 1]
        table[1, 0, :2, 0] = [1, 9]
        table[2, 0, 2, 1] = 600
        result = study.rates(table)
        self.assertAlmostEqual(result["crudeExcess"], .8)
        self.assertEqual(result["support"], 1)
        self.assertEqual(result["adjustedExcess"], 0)
        self.assertAlmostEqual(result["weightingShift"], -.8)
        self.assertEqual(result["lowerBound"], result["upperBound"])
        self.assertEqual(result["supportShift"], 0)

    def test_partial_support_is_not_silently_imputed(self):
        table = np.zeros((5, 1, 3, 2), dtype=np.int64)
        table[0, 0, 0] = [1, 2]
        table[0, 0, 1] = [3, 1]
        table[1, 0, 0] = [1, 0]  # no stable comparison
        table[2, 0, 1] = [0, 12]  # no changes
        result = study.rates(table)
        self.assertEqual(result["support"], .75)
        self.assertEqual(result["standardizedStableError"], .25)
        self.assertEqual(result["stableError"], 13 / 16)
        self.assertAlmostEqual(result["adjustedExcess"], 2 / 3 - .25)
        self.assertAlmostEqual(result["lowerBound"], (2 - 3 * .25 - 1) / 4)
        self.assertAlmostEqual(result["upperBound"], (2 - 3 * .25) / 4)
        self.assertAlmostEqual(result["crudeExcess"] + result["supportShift"] +
                               result["weightingShift"], result["adjustedExcess"])

    def test_one_night_without_quarter_support_suppresses_only_that_design(self):
        sample = np.zeros((22, 2, 5, 4, 3, 2), dtype=np.int64)
        sample[:, :, 0, 0, 0, 1] = 4
        sample[:, :, 0, 0, 1, 0] = 1
        sample[0, 1, 0, 0, 1, 0] = 0
        sample[0, 1, 0, 1, 1, 0] = 1
        summary = study.summarize(sample)
        self.assertEqual(summary["stage"]["estimates"]["adjustedExcess"]["value"], 1)
        quarter = summary["stageQuarter"]
        self.assertEqual(quarter["total"]["supportedNights"], 43)
        self.assertEqual(quarter["total"]["unsupported"], 4)
        self.assertEqual(quarter["total"]["comparators"], 43)
        self.assertNotIn("adjustedExcess", quarter["estimates"])
        self.assertAlmostEqual(quarter["estimates"]["lowerBound"]["value"], 43 / 44)
        self.assertEqual(quarter["estimates"]["upperBound"]["bootstrap95"], [1, 1])

    def test_bad_counts_and_nights_cannot_disappear(self):
        table = np.zeros((5, 1, 3, 2), dtype=np.int64)
        for index, value in ((0, 0), (0, 1), (2, -1), (2, 2880)):
            table.flat[index] = value
            with self.assertRaises(ValueError):
                study.rates(table)
        with self.assertRaises(ValueError):
            study.summarize(np.zeros((22, 1, 5, 4, 3, 2), dtype=np.int64))
        with self.assertRaises(ValueError):
            study.bootstrap(np.ones((44, 1, 2)))

    def test_equal_nights_and_people_in_every_replicate(self):
        sample = np.zeros((22, 2, 5, 4, 3, 2), dtype=np.int64)
        sample[:, 0, 1, 0, 0, 1] = 100
        sample[:, 1, 1, 0, 0, 0] = 1
        sample[:, :, 1, 0, 1, 0] = 20
        summary = study.summarize(sample)
        self.assertEqual(summary["crude"]["crudeExcess"]["bootstrap95"], [.5, .5])
        self.assertEqual(summary["stage"]["estimates"]["adjustedExcess"]["value"], .5)
        self.assertGreater(summary["stage"]["total"]["changeErrors"] /
                           summary["stage"]["total"]["changes"], .99)
        vectors = np.zeros((22, 2, 2))
        vectors[:11, :, 0] = 1
        vectors[:, :, 1] = 1 - vectors[:, :, 0]
        a, b = study.bootstrap(vectors)
        self.assertLess(a["bootstrap95"][0], .4)
        self.assertAlmostEqual(a["bootstrap95"][0], 1 - b["bootstrap95"][1])
        self.assertEqual([a, b], study.bootstrap(vectors))

    def test_published_reference_checks_reject_drift_in_every_gate(self):
        source, prior = study.references()
        # Build pooled audit tables only from released counts. Never infer individual measurements.
        totals = {k: np.array(v["confusion"]) for k, v in source["scopes"]["full"]["models"].items()}
        ordered = np.array(prior["transitions"])
        matrices = np.array([[prior["groups"][g]["confusion"][k] for k in study.METHODS]
                             for g in study.GROUPS])
        joint = np.zeros((3, 5, 4), dtype=np.int64)
        joint[1] = ordered[np.arange(5), np.arange(5)]
        joint[0] = ordered.sum(axis=0) - joint[1]
        joint[2] = np.array([[r[k] for k in study.JOINT] for r in
                             source["scopes"]["full"]["paired"]["stages"]]) - joint.sum(axis=0)
        pooled = np.zeros((22, 2, 5, 4, 3, 2), dtype=np.int64)
        pooled[0, 0, :, 0, :, :] = joint.reshape(3, 5, 2, 2).sum(axis=-1).transpose(1, 0, 2)
        args = (source, prior, pooled, totals, joint, matrices, ordered)
        study.reconcile(*args)
        for array in [pooled, joint, matrices, ordered, *totals.values()]:
            array.flat[-1] += 1
            with self.assertRaises(ValueError):
                study.reconcile(*args)
            array.flat[-1] -= 1


    def test_group_report_matches_published_counts_and_weighting_identities(self):
        source, prior = study.references()
        module = (study.ROOT / "web/lib/sleep-stage-mix-evidence.mjs").read_text().strip()
        self.assertTrue(module.startswith("export const stageMix = ") and module.endswith(";"))
        report = json.loads(module.split(" = ", 1)[1][:-1])
        self.assertEqual(report["protocol"], study.PROTOCOL)
        self.assertEqual(report["transitionPlan"], prior["protocol"])
        self.assertEqual(report["transferPlan"], source["plan"])
        self.assertEqual(report["features"], prior["features"])
        self.assertEqual(report["index"], prior["index"])
        self.assertEqual(report["audit"], source["audit"])
        self.assertEqual(report["bootstrap"], dict(draws=10000, seed=820, unit="participant"))
        self.assertEqual(report["epochs"], prior["epochs"])
        self.assertNotRegex(module, r"ST7[0-9]{2}[12]J|SC4[0-9]{2}[12][A-Z]|\.edf|\.npz")
        crude = report["crude"]
        self.assertAlmostEqual(crude["changeError"]["value"] - crude["stableError"]["value"],
                               crude["crudeExcess"]["value"])
        for key in ("stage", "stageQuarter"):
            design = report[key]
            total, stages = design["total"], design["byStage"]
            self.assertEqual(len(stages), 5)
            for column, value in total.items():
                if column != "supportedNights":
                    self.assertEqual(value, sum(row[column] for row in stages))
            for i, row in enumerate(stages):
                for g, count, error in (("change", "changes", "changeErrors"),
                                        ("stable", "stable", "stableErrors"),
                                        ("unpaired", "unpaired", "unpairedErrors")):
                    original = prior["groups"][g]["confusion"]["combined"][i]
                    self.assertEqual(sum(original), row[count])
                    self.assertEqual(sum(original) - original[i], row[error])
                self.assertEqual(row["changes"], row["supported"] + row["unsupported"])
                self.assertLessEqual(row["supported"], report["stage"]["byStage"][i]["supported"])
                self.assertLessEqual(row["supportedStrata"], row["comparators"])
                self.assertLessEqual(row["comparators"], row["stable"])
                self.assertLessEqual(row["supportedErrors"], row["changeErrors"])
            x = {name: result["value"] for name, result in design["estimates"].items()}
            for obj in [*design["estimates"].values(), *crude.values()]:
                lo, hi = obj["bootstrap95"]
                self.assertTrue(-1 <= lo <= hi <= 1)
                self.assertTrue(-1 <= obj["value"] <= 1)
            self.assertAlmostEqual(x["upperBound"] - x["lowerBound"], 1 - x["support"])
            self.assertEqual("adjustedExcess" in x, total["supportedNights"] == 44)
            if "adjustedExcess" in x:
                self.assertAlmostEqual(x["adjustedExcess"], x["supportedChangeError"] - x["standardizedStableError"])
                self.assertAlmostEqual(x["adjustedExcess"], x["supportedVsAllStable"] + x["weightingShift"])
                self.assertAlmostEqual(x["supportedVsAllStable"], crude["crudeExcess"]["value"] + x["supportShift"])


if __name__ == "__main__":
    unittest.main()
