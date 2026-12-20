"""Offline generated sleep caches and direct indexing checks for paired errors."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_overlap as paired
import sleep_replay as original
import sleep_study as study
import verify_sleep_overlap as check


class JointSleep(unittest.TestCase):
    def test_all_correctness_patterns(self):
        hist = np.eye(16, dtype=np.int64).reshape(16, 1, 16)
        for a, b in paired.PAIRS:
            actual = paired.collapse(hist, a, b)
            for code in range(16):
                first, second = [bool(code & (1 << original.METHODS.index(key))) for key in (a, b)]
                expected = [first and second, second and not first, first and not second, not first and not second]
                np.testing.assert_array_equal(actual[code, 0], expected)
        with self.assertRaises(ValueError):
            paired.collapse(hist, "combined", "eeg")

    def test_draws_keep_both_nights_and_match_literal_person_resampling(self):
        rng = np.random.default_rng(235)
        nights = rng.integers(0, 10, size=(14, 2, 5, 4))
        nights[0] = 0
        nights[1] *= 60
        counts = nights.sum(axis=1)
        result = paired.estimate(counts)
        self.assertEqual(result["people"], 13)
        self.assertEqual(result["windows"], int(nights.sum()))
        # Directly select the same people in both methods, including all their nights.
        draws = np.random.default_rng(818).integers(1, 14, size=(10000, 13))
        both = nights.sum(axis=(1, 2))
        sample = both[draws]
        rates = sample.sum(axis=1)/sample.sum(axis=(1, 2))[:, None]
        personal = (sample[:, :, 1]-sample[:, :, 2])/sample.sum(axis=2)
        for key, values in (("correctionRate", rates[:, 1]), ("lossRate", rates[:, 2]),
                            ("pooledChange", rates[:, 1]-rates[:, 2]), ("personMeanChange", personal.mean(axis=1))):
            np.testing.assert_allclose(result[key]["bootstrap95"], np.percentile(values, (2.5, 97.5)),
                                       atol=1e-14, rtol=0)
        self.assertNotAlmostEqual(result["personMeanChange"]["value"], result["pooledChange"]["value"])
        self.assertAlmostEqual(result["pooledChange"]["value"], (both[:, 1]-both[:, 2]).sum()/both.sum())
        with self.assertRaises(ValueError):
            paired.estimate(counts[:2])
        with self.assertRaises(ValueError):
            paired.estimate(-counts)

    def test_full_generated_replay_and_rechecksummed_prediction_drift(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        (root/"index").write_bytes(b"example")
        ids = [f"SC4{i:02}" for i in range(78)]
        rank = sorted(ids, key=lambda k: sha256(("cerbro-sleep-v1|"+k).encode()).digest())
        pairs, features = {}, []
        rng = np.random.default_rng(932)
        predictions = [{m: bytearray() for m in original.METHODS} for _ in range(5)]
        expected = {k: np.zeros((5, 4), dtype=np.int64) for k in ("full", "sleepContext", "outside")}
        for i, person in enumerate(ids):
            for night in range(2 if i < 75 else 1):
                name = person+str(night)
                pairs[name] = {"PSG": ("", name)}
                # Only wake is excluded by the context mask.
                y = np.array([0, 0, 1, 2, 3, 4, 2, 0, 0]+[0]*night)
                window = np.arange(len(y)) < 8
                row = dict(x=np.zeros((len(y), 3, 12)), y=y, progress=np.arange(len(y))/len(y),
                           window=window, audit=np.array([len(y), 0, 0, 0]))
                np.savez(root/(name+".npz"), **row)
                features.append(row)
                methods = {}
                for m in original.METHODS:
                    pred = np.where(rng.random(len(y)) < .5, y, (y+1) % 5).astype("u1")
                    methods[m] = pred
                    predictions[rank.index(person) % 5][m].extend(pred.tobytes())
                for j, label in enumerate(y):
                    hit = (methods["eeg"][j] == label, methods["combined"][j] == label)
                    outcome = [(True, True), (False, True), (True, False), (False, False)].index(hit)
                    for scope in ("full", "sleepContext" if window[j] else "outside"):
                        expected[scope][label, outcome] += 1
        for fold, outputs in enumerate(predictions):
            for method, data in outputs.items():
                path = root/f"example-{fold}-{method}.pred"
                path.write_bytes(sha256(data).digest()+data)
        lock = root/"lock"
        lock.write_text(study.fingerprint(features))
        self.enterContext(patch.object(original, "LOCK", lock))
        self.enterContext(patch.object(original, "cache_id", return_value="example"))
        self.enterContext(patch.object(original.release, "inventory", return_value=pairs))
        matrices, folds, joint = original.collect(root, paired=True)
        ref = paired.published()
        ref.update(featuresSha256=lock.read_text(), folds=folds,
                   **{k:study.summarize(v) for k, v in matrices.items()})
        self.enterContext(patch.object(paired, "published", return_value=ref))
        report = check.verified(root)
        changed = json.loads(json.dumps(report))
        changed["scopes"]["outside"]["combined-eeg"]["personMeanChange"]["bootstrap95"][0] += .01
        with self.assertRaises(ValueError):
            check.check(changed, report)
        with self.assertRaises(ValueError):
            check.check(dict(report, persons=[]), report)
        self.assertNotIn(ids[0], json.dumps(report))
        self.assertNotIn(str(root), json.dumps(report))
        for scope, counts in expected.items():
            actual = report["scopes"][scope]["combined-eeg"]
            self.assertEqual(actual["people"], 78)
            self.assertEqual(actual["windows"], counts.sum())
            self.assertEqual(actual["stages"], [dict(zip(paired.FIELDS, row)) for row in counts])
        joint["full"][0, 0, 0] += 1
        with self.assertRaisesRegex(ValueError, "support"):
            paired.validate(matrices, joint)
        # Damage a prediction with a fresh valid local checksum. The original
        # published confusion and interval comparison still must stop export.
        path = root/"example-0-combined.pred"
        data = bytearray(path.read_bytes()[32:])
        data[0] = (data[0]+1) % 5
        path.write_bytes(sha256(data).digest()+data)
        with self.assertRaises(AssertionError):
            paired.generate(root)

    def test_direct_branch_rejects_crossed_labels_and_bad_predictions(self):
        truth = np.array([0, 1, 0, 1])
        groups = np.array([0, 0, 1, 1])
        columns = dict.fromkeys(study.METHODS, truth)
        window = truth.astype(bool)
        for pred, mask in [(columns, ~window), (dict(columns, eeg=truth[:-1]), window),
                           (dict(columns, combined=np.full(4, 5)), window)]:
            with self.assertRaises(ValueError):
                check.independent_counts(truth, pred, groups, mask)
        out = check.independent_counts(truth, columns, groups, window)
        rates = check.direct_rates(out["outside"]["combined-eeg"])
        self.assertEqual(rates["windows"], 2)
        self.assertEqual(rates["pooledChange"]["bootstrap95"], [0., 0.])
        with self.assertRaises(ValueError):
            check.check(float("nan"), .5)

    def test_published_disjoint_subsets(self):
        ref = paired.published()
        self.assertEqual(ref["featuresSha256"], original.LOCK.read_text().strip())
        outside = {}
        for method in original.METHODS:
            a, b = [np.array(ref[k]["models"][method]["confusion"]) for k in original.MASKS]
            outside[method] = a-b
            self.assertTrue(np.all(a >= b))
            self.assertEqual((a-b)[1:].sum(), 0)
            self.assertEqual((a-b).sum(), 214542)
        self.assertEqual(outside["combined"][0, 0]-outside["eeg"][0, 0], 2768)
