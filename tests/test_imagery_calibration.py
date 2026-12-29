import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import imagery_calibration as study


def trials():
    labels = [(person, run, 1 if index % 2 else -1)
              for person in range(60) for run in (4, 8, 12)
              for index in range(14 if run == 4 and person < 8 else 15)]
    return dict(zip(("person", "run", "label"), np.array(labels).T))


def covariance(n):
    x = np.random.default_rng(802).normal(size=(n, 3, 10, 12))
    x -= x.mean(axis=2, keepdims=True)
    cov = x @ x.transpose(0, 1, 3, 2)
    return cov / np.trace(cov, axis1=2, axis2=3)[:, :, None, None]


class CalibrationTests(unittest.TestCase):
    def test_development_only_and_missing_input_fails_without_substitution(self):
        self.assertEqual(len(study.development()), 64)
        self.assertEqual(set(study.development()), study.baseline.TRAIN)
        for path, pin in study.LOCK.items():
            self.assertEqual(study.sha256((study.ROOT / path).read_bytes()).hexdigest(), pin)
        opened = []

        def verified(path, digest):
            if path.name != study.INDEX:
                opened.append(path.name)
                if len(opened) == 192:
                    raise ValueError("missing EDF")
            return b""

        fake = {f"{person}R{run:02}.edf": f"{person}{run}" for person in study.development()
                for run in study.mi.RUNS}
        with patch.object(study, "verified", verified), patch.object(study, "private", lambda a: a), \
                patch.object(study, "inventory", return_value=fake), patch.object(study, "collect", return_value=[]), \
                patch.object(study, "pin_rows", return_value=[]):
            with self.assertRaisesRegex(ValueError, "missing EDF"):
                study.extract(Path("dummy"), None)
        self.assertEqual(len(opened), 192)
        self.assertEqual(set(opened), set(fake))

    def test_no_target_enters_the_donor_model_or_later_run_enters_calibration(self):
        rows = trials()
        donor, test, calibration = study.split(rows)
        self.assertFalse((donor & test).any())
        self.assertEqual(set(rows["person"][donor]), set(range(0, 60, 3)))
        self.assertEqual(set(rows["run"][donor]), {4, 8})
        self.assertEqual(set(rows["run"][test]), {12})
        self.assertEqual(len(calibration), 40)
        for brief, longer, selected in calibration:
            self.assertEqual(set(rows["person"][brief]), set(rows["person"][selected]))
            self.assertEqual(set(rows["person"][longer]), set(rows["person"][selected]))
            self.assertFalse(np.any(longer & (test | donor)))
            self.assertEqual(set(rows["run"][brief]), {4})
            self.assertEqual(set(rows["run"][longer]), {4, 8})
        rows["label"][(rows["person"] == 1) & (rows["run"] == 12)] = 1
        with self.assertRaises(ValueError):
            study.split(rows)

    def test_post_and_pre_are_window_local(self):
        rng = np.random.default_rng(915)
        x = rng.normal(size=(10, 320))
        _, a = study.spatial(x)
        _, b = study.spatial(x + rng.normal(size=(1, 320)) + rng.normal(size=(10, 1)))
        np.testing.assert_allclose(a, b, atol=1e-14, rtol=0)
        np.testing.assert_allclose(np.trace(a, axis1=1, axis2=2), 1)
        with self.assertRaises(ValueError):
            study.spatial(np.zeros((10, 320)))

    def test_original_spatial_solver_and_second_solution_agree(self):
        tensor = covariance(35)
        x, hold = tensor[:15], tensor[15:]
        y = np.array([-1, 1] * 7 + [1])
        values = study.scores(x, y, hold)
        np.testing.assert_allclose(values[:, 0], values[:, 1], atol=1e-8, rtol=0)
        np.testing.assert_array_equal(np.where(values[:, 0] >= 0, 1, -1), study.transfer.decode(x, y, hold))
        # Modifying another test example must have no effect on the first prediction.
        altered = hold.copy()
        altered[-1] = x[0]
        np.testing.assert_allclose(values[0], study.scores(x, y, altered)[0], atol=1e-12)
        with self.assertRaises(ValueError):
            study.scores(x, np.ones(len(y)), hold)
        malformed = x.copy()
        malformed[0, 0] = 0
        with self.assertRaises(ValueError):
            study.scores(malformed, y, hold)

    def test_blend_uses_scores_and_any_sign_mismatch_stops_scoring(self):
        donor = np.array([[-.1, -.1], [.9, .9], [1., 1.]])
        personal = np.array([[.2, .2], [-.4, -.4], [-1., -1.]])
        answer = study.blend(donor, personal)
        np.testing.assert_allclose(answer[:, 0], [.05, .25, 0])
        self.assertTrue((answer >= 0).all())
        with self.assertRaises(ValueError):
            study.checked(np.array([[-1e-14, 1e-14]]))
        with self.assertRaises(ValueError):
            study.checked(np.array([[1., 1.01]]))
        with self.assertRaises(ValueError):
            study.blend(donor, personal[:2])

    def test_class_and_person_weighting_avoid_trial_pooling(self):
        people = np.array([i for i in range(60) if i % 3])
        ids, truth, guesses = [], [], []
        for j, person in enumerate(people):
            labels = [-1] * (90 if j >= 20 else 3) + [1] * 3
            truth.extend(labels)
            ids.extend([person] * len(labels))
            guesses.extend(labels if j >= 20 else [-1] * len(labels))
        values, matrix, hits = study.accuracy_table(
            np.array(truth), np.array(ids), np.column_stack([guesses, guesses]))
        self.assertEqual(values.mean(), .75)
        self.assertGreater(hits.mean(), .95)
        self.assertEqual(matrix.trace(), hits.sum())
        draws = np.random.default_rng(study.BOOT_SEED).integers(0, 40, size=(study.DRAWS, 40))
        result = study.intervals(values, draws)
        expected = np.quantile(values[draws].mean(axis=1), [.025, .975])
        np.testing.assert_array_equal(result["bootstrap95"], expected)
        self.assertEqual(study.signs(values - .5), dict(improved=20, tied=20, declined=0))

    def test_held_labels_never_reach_prediction_or_permutation(self):
        rows = trials()
        for key in study.CONDITIONS:
            rows[key] = np.column_stack([rows["person"], rows["run"]])
        def supervised(train, labels, held):
            self.assertNotIn(12, train[:, 1])
            self.assertEqual(set(held[:, 1]), {12})
            self.assertEqual(train.shape[0], len(labels))
            donor_mode = len(set(train[:, 0])) > 1
            if donor_mode:
                self.assertTrue(set(train[:, 0]).isdisjoint(held[:, 0]))
            else:
                self.assertEqual(set(train[:, 0]), set(held[:, 0]))
            weighted = np.dot(labels, np.arange(1, len(labels) + 1))
            return np.full((len(held), 2), weighted / len(labels))
        with patch.object(study, "scores", supervised), patch.object(study, "SHUFFLES", 3):
            first, _, y, ids = study.predict(rows)
            later = rows["run"] == 12
            rows["label"][later] *= -1
            second, _, revised, new_ids = study.predict(rows)
        np.testing.assert_array_equal(ids, new_ids)
        np.testing.assert_array_equal(y, -revised)
        for condition in study.CONDITIONS:
            for key in first[condition]:
                np.testing.assert_array_equal(first[condition][key], second[condition][key])
        for a, b in zip(first["shuffled"], second["shuffled"]):
            np.testing.assert_array_equal(a["blend"], b["blend"])

    def test_paired_discordance_and_repeated_labels_are_separate(self):
        rows = trials()
        test = study.split(rows)[1]
        y, p = rows["label"][test], rows["person"][test]
        correct = np.column_stack((y, y))
        fit = dict(donor=correct, personal=-correct, blend=correct)
        cases = {k: fit.copy() for k in study.CONDITIONS}
        cases["post"].update(personalTwo=correct, blendTwo=-correct)
        cases["shuffled"] = [dict(personal=-correct, blend=-correct) for _ in range(study.SHUFFLES)]
        omitted = [correct] * 20
        report = study.outcomes(y, p, cases, omitted)
        primary = report["contrasts"]["post"]["blend-personal"]
        self.assertEqual(primary["improved"], 40)
        self.assertEqual(primary["lost"], [0, 0])
        self.assertEqual(sum(primary["corrected"]), len(y))
        self.assertEqual(primary["bootstrap95"], [1, 1])
        self.assertEqual(report["omitDonor"], dict(count=20, minimum=1, maximum=1))
        control = report["contrasts"]["realMinusShuffled"]["blend"]
        self.assertEqual(control["repeats"], study.SHUFFLES)
        self.assertEqual(sum(control["corrected"]), len(y) * study.SHUFFLES)
        self.assertEqual(control["value"], 1)
        with self.assertRaises(ValueError):
            study.outcomes(y, p, cases, omitted[:-1])

    def test_release_pairs_reconcile_person_counts_and_trial_support(self):
        text = (study.ROOT / "web/lib/imagery-calibration-evidence.mjs").read_text().strip()
        self.assertTrue(text.startswith("export const imageryCalibration = ") and text.endswith(";"))
        self.assertNotRegex(text, r"\\bS[0-9]{3}R|\\.edf|\\.npz|\\bids\\b|coefficients|predictions")
        r = json.loads(text.split(" = ", 1)[1][:-1])
        self.assertEqual(r["protocol"], study.PROTOCOL)
        self.assertEqual(r["index"], study.PIN)
        self.assertEqual(r["tensors"], study.cache.PIN)
        a = r["acquisition"]
        self.assertEqual([a[k] for k in ("candidates", "screened", "eligible", "keptRecordings", "retained")],
                         [64, 192, 60, 180, 2692])
        self.assertEqual(a["cues"], a["timing"] + a["amplitude"] + a["retained"] + a["droppedWithPerson"])
        self.assertEqual(sum(sum(v) for group in r["support"].values() for v in group.values()), a["retained"])
        self.assertEqual(r["donors"], 20)
        self.assertEqual(r["targets"], 40)
        self.assertEqual(r["bootstrap"], dict(draws=10000, seed=88122, unit="target person"))
        self.assertEqual(r["permutations"], dict(count=32, seed=88121, unit="target run 04"))
        self.assertEqual(r["omitDonor"]["count"], 20)
        self.assertLessEqual(r["omitDonor"]["minimum"], r["omitDonor"]["maximum"])
        support = np.array(r["support"]["target"]["12"])
        self.assertEqual(sum(support), r["testTrials"])
        for scope, models in r["models"].items():
            repetitions = 32 if scope == "shuffled" else 1
            for model in models.values():
                confusion = np.array(model["confusion"])
                self.assertEqual(confusion.shape, (2, 2))
                self.assertTrue((confusion >= 0).all())
                np.testing.assert_array_equal(confusion.sum(axis=1), support * repetitions)
                self.assertEqual(sum(model["relativeToHalf"].values()), r["targets"])
                lo, hi = model["bootstrap95"]
                self.assertTrue(0 <= lo <= hi <= 1)
        for scope, pairs in r["contrasts"].items():
            for name, delta in pairs.items():
                if scope == "realMinusShuffled":
                    a, b = r["models"]["post"][name], r["models"]["shuffled"][name]
                    times = 32
                else:
                    first, second = name.split("-")
                    a, b = r["models"][scope][first], r["models"][scope][second]
                    times = 1
                self.assertEqual(delta["repeats"], times)
                self.assertAlmostEqual(delta["value"], a["value"] - b["value"])
                self.assertEqual(sum(delta[k] for k in ("improved", "tied", "declined")), r["targets"])
                net = times * np.diag(a["confusion"]) - np.diag(b["confusion"])
                np.testing.assert_array_equal(net, np.subtract(delta["corrected"], delta["lost"]))
                self.assertTrue(np.all(np.add(delta["corrected"], delta["lost"]) <= times * support))
                lo, hi = delta["bootstrap95"]
                self.assertTrue(-1 <= lo <= hi <= 1)


if __name__ == "__main__":
    unittest.main()
