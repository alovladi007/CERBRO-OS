"""Generated inputs and aggregate invariants. Network access is never needed."""
import hashlib
import json
from pathlib import Path
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_transfer as eeg
import gaze_sensitivity as gaze
import sleep_study as sleep
import connectome_study as fc
import cho_study as cho
from verify_transfer import independent_decode, independent_features


def evidence(name):
    js = (ROOT / f"web/lib/{name}-evidence.mjs").read_text()
    data = json.loads(js.split("export const evidence = ")[1].strip().rstrip(";"))
    for file, digest in data["sha256"].items():
        assert hashlib.sha256((ROOT / "scripts" / file).read_bytes()).hexdigest() == digest, file
    return data


class External(unittest.TestCase):
    def test_eye_projection_training_rank_and_recovery(self):
        rng = np.random.default_rng(723)
        signals = rng.normal(size=(18, 500, 13))
        w = rng.normal(size=(3, 10))
        signals[:, :, :10] = signals[:, :, 10:] @ w
        brain, eye, summary = gaze.design(signals)
        self.assertEqual(summary.shape, (18, 9))
        np.testing.assert_allclose(gaze.projection(brain, eye), w, atol=1e-10)
        with self.assertRaises(ValueError):
            gaze.projection(brain, eye*0)

    def test_eye_release_replicates_original_models(self):
        r = evidence("gaze")
        old = evidence("eeg-transfer")["calibrated"]
        self.assertEqual(r["trials"], old["trials"])
        for key in ("post_original", "post_eye", "pre_original"):
            ref = {"post_original": "spatial", "post_eye": "eye", "pre_original": "earlySpatial"}[key]
            self.assertEqual(r["models"][key], old["models"][ref])
        for key, row in r["differences"].items():
            a, b = [r["models"][k]["balancedAccuracy"] for k in key.split("-")]
            self.assertAlmostEqual(a-b, row["change"])
        for arm in r["models"].values():
            self.assertEqual(np.sum(arm["confusion"]), 1183)

    def test_sleep_release_accounting_and_independent_metrics(self):
        result = evidence("sleep")
        self.assertEqual(result["featuresSha256"], sleep.LOCK.read_text().strip())
        self.assertEqual(result["files"], result["nights"]*2)
        self.assertEqual(result["participants"], sum(row["people"] for row in result["folds"]))
        self.assertEqual([r["people"] for r in result["folds"]], [16, 16, 16, 15, 15])
        self.assertEqual(result["full"]["epochs"], sum(row["epochs"] for row in result["folds"]))
        audit = result["audit"]
        self.assertEqual(result["full"]["epochs"], audit["total"]-audit["amplitude"]-audit["movement"]-audit["unknown"])
        self.assertLess(result["sleepContext"]["epochs"], result["full"]["epochs"])
        for scope in ("full", "sleepContext"):
            group = result[scope]
            self.assertEqual(set(group["models"]), set(sleep.METHODS))
            for key, model in group["models"].items():
                c = np.array(model["confusion"])
                self.assertEqual(c.shape, (5, 5))
                self.assertEqual(c.sum(), group["epochs"])
                self.assertEqual(model["support"], group["models"]["eeg"]["support"])
                self.assertTrue((np.array(result["full"]["models"][key]["confusion"]) >= c).all())
                for field, value in sleep.metrics(c).items():
                    np.testing.assert_allclose(model[field], value)
                for lower, upper in model["bootstrap95"].values():
                    self.assertLessEqual(lower, upper)
            for key, pair in group["differences"].items():
                first, second = [group["models"][k]["macroF1"] for k in key.split("-")]
                self.assertAlmostEqual(first-second, pair["change"])

    def test_spectral_covariance_matches_direct_transform(self):
        rng = np.random.default_rng(33)
        for n in (320, 500, 1024):
            x = rng.normal(size=(10, n))
            f = cho.spectral if n == 1024 else eeg.features
            local, covs = f(x)
            a, b = independent_features(x)
            np.testing.assert_allclose(a, local, atol=1e-11)
            np.testing.assert_allclose(b, covs, atol=1e-11)
            np.testing.assert_allclose(np.trace(covs, axis1=1, axis2=2), 1)
            np.testing.assert_allclose(f(x + rng.normal(size=n))[1], covs, atol=1e-11)
        with self.assertRaises(ValueError):
            eeg.features(np.zeros((10, 500)))

    def test_filters_use_training_and_are_reference_invariant(self):
        rng = np.random.default_rng(129)
        x = np.stack([eeg.features(rng.normal(size=(10, 320)))[1] for _ in range(50)])
        y = np.tile([-1, 1], 20)
        a = eeg.decode(x[:40], y, x[40:])
        np.testing.assert_array_equal(a, independent_decode(x[:40], y, x[40:]))
        np.testing.assert_array_equal(a, eeg.decode(x[:40], y, np.concatenate((x[40:], x)))[:10])
        with self.assertRaises(ValueError):
            eeg.filters(x[:40], y*0)

    def test_graz_block_indexing_and_omitted_history(self):
        rng = np.random.default_rng(173)
        samples = rng.normal(size=(48*1500, 25))
        run = dict(fs=250, trial=1+1500*np.arange(48), y=np.tile([1, 2, 3, 4], 12),
                   artifacts=np.zeros(48), X=samples, classes=["left hand", "right hand", "feet", "tongue"])
        run["artifacts"][0] = 1
        rows = eeg.graz_run(run, eeg.Counter())
        self.assertEqual(len(rows), 23)
        self.assertEqual(rows[0]["sequence"], [-1, 2])
        self.assertEqual(rows[1]["sequence"], [0, 5])
        self.assertEqual(rows[0]["label"], 1)
        np.testing.assert_allclose(rows[0]["post"], independent_features(samples[2250:2750, eeg.PICKS].T)[0])
        samples[:, 22:] *= 100
        b = eeg.graz_run(run, eeg.Counter())
        np.testing.assert_array_equal(rows[0]["spatial"], b[0]["spatial"])
        run["trial"][0] = 0
        with self.assertRaises(ValueError):
            eeg.graz_run(run, eeg.Counter())

    def test_sign_flip_and_transfer_accounts(self):
        self.assertAlmostEqual(eeg.sign_flip(np.ones(9)), 2/512)
        self.assertEqual(eeg.sign_flip(np.zeros(9)), 1.)
        data = evidence("eeg-transfer")
        a, total = data["audit"], data["external"]["trials"]
        self.assertEqual(total, a["hand"]-a["marked"]-a["timing"]-a["amplitude"])
        self.assertEqual(data["sourceTest"]["models"]["post"]["confusion"], [[555, 416], [401, 546]])
        for k, scores in data["external"]["models"].items():
            m = np.add(*[r["models"][k]["confusion"] for r in data["byDay"].values()])
            np.testing.assert_array_equal(m, scores["confusion"])
            self.assertEqual(m.sum(), total)
            self.assertEqual(scores["above"]+scores["below"]+scores["tied"], 9)
        self.assertTrue(data["refit"]["difference"][0] < 0 < data["refit"]["difference"][1])

    def test_match_rejections_and_class_streams(self):
        rng = np.random.default_rng(10)
        data = dict(marker=np.array([1023, 4607]), left=rng.normal(scale=32, size=(14, 7168)),
                    right=rng.normal(scale=32, size=(14, 7168)), left_voltage=[0], left_mi=[0], right_voltage=[], right_mi=[])
        audit = eeg.Counter()
        rows = cho.trials(data, audit)
        self.assertEqual(audit["both"], 1)
        self.assertEqual([r["label"] for r in rows], [-1, 1, 1])
        self.assertFalse(any("sequence" in r for r in rows))
        data["left"][10:] *= 2
        b = cho.trials(data, eeg.Counter())
        np.testing.assert_array_equal(b[0]["spatial"], rows[0]["spatial"])
        np.testing.assert_allclose(b[0]["muscle"]-rows[0]["muscle"], np.log10(4))


class Connectivity(unittest.TestCase):
    def test_permutation_matches_literal_refits_including_training_pairs(self):
        rng = np.random.default_rng(31)
        groups = np.repeat(np.arange(3), [6, 5, 4])
        x, y = rng.normal(size=(15, 6)), rng.normal(size=(15, 9))
        parts = fc.folds(groups, x, y)
        orders = np.tile(np.arange(len(y)), (6, 1))
        for a, b, w, scores in parts:
            self.assertTrue(set(groups[a]).isdisjoint(groups[b]))
            np.testing.assert_allclose(w.sum(axis=1), 1.)
            orders[:, b] = rng.permuted(orders[:, b], axis=1)
            pred = w @ y[a]
            incorrect = [np.mean((np.delete(pred, j, axis=0)-y[k])**2) for j, k in enumerate(b)]
            np.testing.assert_allclose(incorrect, scores[:, 2])
            altered = x.copy()
            altered[b[-1]] *= 1e6
            np.testing.assert_allclose(fc.weights(altered[a], altered[b])[:-1], w[:-1])
        slow = [fc.describe(fc.folds(groups, x, y[p]))["overall"]["mse"] for p in orders]
        np.testing.assert_allclose(slow, fc.permuted_losses(parts, y, orders), atol=1e-12)
        self.assertTrue(0 < fc.null(parts, y, 300)["p"] <= 1)

    def test_atlas_and_held_center_accounting(self):
        d = evidence("connectome")
        self.assertEqual(sum(d["sites"].values()), d["participants"])
        follow = d["followup"]
        self.assertEqual(follow["sha256"], hashlib.sha256((ROOT/"scripts/connectome_nested.py").read_bytes()).hexdigest())
        self.assertAlmostEqual(follow["fixed"], d["studies"]["desikan-full"]["measures"]["cohi"]["forward"]["overall"]["gain"])
        for m, row, counts in zip(follow["selected"], follow["validation"], follow["bootstrap"]["selectionCounts"]):
            self.assertEqual(m, follow["penalties"][np.argmin(row)])
            self.assertEqual(sum(counts), 10000)
        for name, study in d["studies"].items():
            self.assertEqual(study["sessions"], 121 if name.endswith("full") else 72)
            if "atlas" in study:
                a = study["atlas"]
                n = len(set(a["labels"]))
                for k in ("fmri", "alpha"):
                    self.assertEqual(len(a[k]), n*(n-1)//2)
            for metric in study["measures"].values():
                self.assertEqual(len(metric["bands"]), 5)
                for direction in ("forward", "reverse"):
                    result = metric[direction]
                    mse, base = [np.mean([r[k] for r in result["sites"]]) for k in ("mse", "baseline")]
                    self.assertAlmostEqual(result["overall"]["gain"], 1-mse/base)
        with self.assertRaises(ValueError):
            fc.vector(np.ones(10), 10)
        with self.assertRaises(ValueError):
            fc.vector(np.array([1., np.nan]), 2)


class Nested(unittest.TestCase):
    def test_outer_data_cannot_change_its_own_model_selection(self):
        import connectome_nested as nested
        rng = np.random.default_rng(504)
        x = rng.normal(size=(31, 23))
        y = rng.normal(size=(31, 17))
        idx = np.array_split(np.arange(len(x)), 4)
        r = nested.nested(x, y, idx)
        for k, b in enumerate(idx):
            altered = x.copy()
            altered[b] = 500+rng.normal(size=(len(b), 23))
            outcomes = y.copy()
            outcomes[b] *= -13
            s = nested.nested(altered, outcomes, idx)
            np.testing.assert_allclose(r["validation"][k], s["validation"][k], atol=1e-12)
            self.assertEqual(r["selected"][k], s["selected"][k])
            a = np.concatenate([v for j, v in enumerate(idx) if j != k])
            independent = (fc.weights(x[a], x[b]) @ y[a] - y[b])**2
            self.assertAlmostEqual(r["held"][k, 1], independent.mean())
        with self.assertRaises(ValueError):
            nested.nested(x, y, [idx[0], idx[0], *idx[2:]])
        result = nested.bootstrap(x, y, idx, 4)
        self.assertEqual([sum(row) for row in result["selectionCounts"]], [4]*4)


class SecondTransfer(unittest.TestCase):
    def test_evidence_and_reductions(self):
        data = evidence("cho")
        self.assertEqual(data["amendment"], cho.AMENDMENT)
        self.assertEqual(data["gain"], cho.GAIN)
        self.assertEqual(len(cho.cho_fetch.manifest()), 52)
        for audit, reference in (("audit", "external"), ("authorOnlyAudit", "sensitivity")):
            a, result = data[audit], data[reference]
            kept = a["original"]-a["muscle"]-a["voltage"]+a["both"]-a["amplitude"]-a["excludedTrials"]
            self.assertEqual(result["trials"], kept)
            self.assertEqual(result["participants"]+a["excluded"], 52)
            self.assertNotIn("sequence", result["models"])
            for row in result["models"].values():
                self.assertEqual(np.sum(row["confusion"]), kept)
        for method in data["curves"]["ranges"].values():
            for experiment in method.values():
                self.assertEqual(len(experiment), len(data["curves"]["sizes"]))
                self.assertTrue(all(0 <= a <= b <= c <= 1 for a, b, c in experiment))
