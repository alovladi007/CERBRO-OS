"""Generated matrix controls and public method pins. No cache access or input discovery."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from unittest.mock import patch
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_repeatability as study


def tables(values, denominator=2):
    counts = np.zeros((len(values), 2, 5, 5), dtype=np.int64)
    for i, pair in enumerate(values):
        for j, k in enumerate(pair):
            for s in range(5):
                counts[i, j, s, s] = k
                counts[i, j, s, (s+1) % 5] = denominator-k
    return counts


def pair(key):
    return {name: ("sleep-telemetry/"+key+"0-"+name+".edf", digest*64)
            for name, digest in (("PSG", "1"), ("Hypnogram", "2"))}


class RepeatabilityTests(unittest.TestCase):
    def test_original_receipt_reconstruction_and_drift(self):
        self.assertEqual(study.pins(), sha256(Path(study.__file__).read_bytes()).hexdigest())
        _, reference = study.frozen.references()
        committed = json.loads(study.public(study.RECEIPT))
        keys = ("scopes", "audit", "trailingSeconds", "identicalDecisions", "decisions", "scorePositions",
                "maxScoreSpread", "absoluteTolerance", "coefficientBitsEqual", "samePathScoreBitsEqual")
        results = {key: committed[key] for key in keys}
        study.verify_receipt(committed["indexedDigests"], study.CHECKPOINT, reference, results)
        results["maxScoreSpread"] = 0.
        with self.assertRaisesRegex(ValueError, "receipt"):
            study.verify_receipt(committed["indexedDigests"], study.CHECKPOINT, reference, results)
        with patch.dict(study.PINS, {study.PLAN: "0"*64}), self.assertRaisesRegex(ValueError, "Changed"):
            study.pins()

    def test_pair_identity_and_order(self):
        keys = [f"ST7{i:02}{j}J" for i in range(22) for j in (1, 2)]
        study.verify_order(keys)
        for invalid in (keys[:-1], keys[:1]*2+keys[2:], keys[::-1], keys[:2][::-1]+keys[2:],
                        keys[1:]+["ST7993J"]):
            with self.assertRaises(ValueError):
                study.verify_order(invalid)
        study.verify_pair(keys[0], pair(keys[0]))
        for invalid in (pair(keys[1]), {}, {**pair(keys[0]), "PSG": ("wrong", "f"*64)}):
            with self.assertRaises(ValueError):
                study.verify_pair(keys[0], invalid)

    def test_singleton_reader_and_two_prediction_paths(self):
        key = "ST7001J"
        spec = pair(key)
        x = np.zeros((2, 37))
        x[:, -1] = [.25, .75]
        y, p = np.array([0, 1]), np.array([1, 1])
        row = (0, x, y, np.array([False, True]), np.array([2, 0, 0, 0]), 10)
        with patch.object(study.frozen.transfer, "rows", return_value=[row]) as read, \
                patch.object(study.frozen, "infer", return_value=(p, p, 0.)) as infer:
            result, counts, tail, same, spread = study.read_night(None, key, spec, None, None)
            read.assert_called_once_with(None, {key: spec})
            self.assertEqual((result["full"].sum(), result["full"].trace()), (2, 1))
            self.assertEqual(result["sleepContext"].sum(), 1)
            self.assertEqual((tail, same, spread), (10, 2, 0.))
            infer.return_value = (p, y, 0.)
            with self.assertRaisesRegex(ValueError, "Confusion"):
                study.read_night(None, key, spec, None, None)
            read.return_value = [(7, *row[1:])]
            with self.assertRaisesRegex(ValueError, "ordinal"):
                study.read_night(None, key, spec, None, None)

    def test_matching_and_reversal(self):
        matched = tables([(0, 0), (1, 1), (2, 2)])
        crossed = tables([(0, 2), (1, 1), (2, 0)])
        for data, expected in [(matched, [0, 2/3, 2/3]), (crossed, [2/3, 1/3, -1/3])]:
            matrix, _ = study.distances(data)
            actual = study.observed(matrix)
            np.testing.assert_allclose(actual[:3], expected)
            np.testing.assert_allclose(actual[3:], np.repeat(expected, 2))
            values, deletion = study.exact_review(data, matrix)
            np.testing.assert_allclose(values, actual*100)
            self.assertEqual(deletion["omissions"], 3)
        self.assertEqual((deletion["zero"], deletion["negative"], deletion["positive"]), (2, 1, 0))

    def test_unequal_lengths_do_not_reweight_people(self):
        data = tables([(0, 1), (1, 1), (2, 2)])
        data[1:] *= 40
        data[0, 1] *= 6
        matrix, _ = study.distances(data)
        self.assertAlmostEqual(study.observed(matrix)[0], 1/6)
        values, deletion = study.exact_review(data, matrix)
        self.assertAlmostEqual(values[0], 100/6)
        self.assertEqual(deletion["positive"], 2)
        reversed_matrix, _ = study.distances(data[:, ::-1])
        np.testing.assert_allclose(study.observed(matrix), study.observed(reversed_matrix))

    def test_missing_stages_bound_instead_of_filtering(self):
        data = tables([(2, 2)]*3)
        data[:, :, 1:, :] = 0
        matrix, support = study.distances(data)
        self.assertEqual(support, dict(nightStages=30, pairedStages=15,
                                       supportedNightStages=6, supportedPairedStages=3))
        expected = [0, 0, 0, 0, .8, 0, .8, -.8, .8]
        np.testing.assert_allclose(study.observed(matrix), expected)
        exact, _ = study.exact_review(data, matrix)
        np.testing.assert_allclose(exact, 100*np.array(expected))

    def test_stage_mix_with_unchanged_recalls(self):
        data = tables([(2, 2)]*3)
        data[:, :, 0, :2] = [0, 1]
        data[:, 1, 0, 1] = 20
        matrix, _ = study.distances(data)
        self.assertGreater(study.observed(matrix)[0], .5)
        np.testing.assert_allclose(matrix[1:], 0)
        study.exact_review(data, matrix)

    def test_duplicate_resample_indices_never_cross_same_source(self):
        matrix, _ = study.distances(tables([(0, 0), (1, 1), (2, 2)]))
        draws = np.array([[0, 0, 1], [2, 0, 2]], dtype=np.int64)
        result = study.resample(matrix, draws)
        np.testing.assert_allclose(result[:, :3], [[0, .5, .5], [0, 1, 1]])
        for invalid in ([[0, 0, 0]], [[0, 0, 3]], [[1, 1, -1]], [[2, 2]]):
            with self.assertRaises(ValueError):
                study.resample(matrix, np.array(invalid, dtype=np.int64))

    def test_malformed_counts(self):
        valid = tables([(2, 2)]*3)
        for bad in (valid[:, 0], valid.astype(float), valid[:2], -valid, valid*1000):
            with self.assertRaises(ValueError):
                study.distances(bad)
        valid[0, 0] = 0
        with self.assertRaises(ValueError):
            study.distances(valid)

    def test_constant_support_zero_and_group_only(self):
        report = study.summarize(tables([(1, 1)]*22))
        self.assertEqual(report["observed"]["contrast"], dict(estimate=0, interval=[0, 0]))
        self.assertEqual(report["deletion"], dict(omissions=22, minimum=0, maximum=0,
                                                    positive=0, negative=0, zero=22))
        self.assertEqual((report["matchedPairs"], report["mismatchedPairs"]), (22, 462))
        self.assertEqual(report["standardized"]["supportedPairedStages"], 110)
        self.assertEqual(report["bootstrap"]["draws"], 10000)
        self.assertEqual(report["bootstrap"]["seed"], 823)
        self.assertLess(len(study.frozen.encode(report)), 4096)
        self.assertNotRegex(json.dumps(report), r"ST7|[.]edf|slot|matrix|indices")

    def test_batched_percentiles_follow_the_declared_vector_order(self):
        matrix, _ = study.distances(tables([(i % 3, (i*i+1) % 3) for i in range(22)]))
        n = 197
        draws = np.random.default_rng(823).integers(0, 22, size=(n, 22), dtype=np.int64)
        expected = []
        raw = matrix[0]
        for row in draws.tolist():
            w = sum(raw[i, i] for i in row)/len(row)
            other = [raw[i, j] for i in row for j in row if i != j]
            c = sum(other)/len(other)
            expected.append((w, c, c-w))
        with patch.object(study, "DRAW_COUNT", n):
            observed = study.boot(matrix)
        np.testing.assert_allclose(observed[:, :3], np.quantile(expected, [.025, .975], axis=0),
                                   rtol=0, atol=1e-12)


if __name__ == "__main__":
    unittest.main()
