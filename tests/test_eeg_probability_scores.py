"""Generated controls only. No recording, training or scoring inputs."""
import json
from math import fsum
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_probability_scores as scoring


def same(values):
    return {k:np.asarray(values, dtype=np.float64) for k in ("pre", "post", "band")}


class ProbabilityScores(unittest.TestCase):
    def test_one_person_perfect_and_reversed(self):
        scores = dict(pre=[1., 0.], post=[0., 1.], band=[.5, .5])
        result = scoring.summarize(scores, [0, 1], [0, 0])
        self.assertEqual(set(result), {"models", "effects", "checkMax"})
        self.assertEqual(result, json.loads(json.dumps(result, allow_nan=False)))
        self.assertEqual(result["checkMax"], 0.)
        for key, expected in (("pre", 1.), ("post", 0.), ("band", .25)):
            model = result["models"][key]
            self.assertEqual(set(model), {"brier", "interval", "bins"})
            self.assertEqual(model["brier"], expected)
            self.assertEqual(model["interval"], [expected, expected])
            self.assertEqual(len(model["bins"]), 10)
        bins = result["models"]["post"]["bins"]
        self.assertEqual(bins[0], dict(trials=1, totalWeight=.5, meanProbability=0., observedRate=0.))
        self.assertEqual(bins[9], dict(trials=1, totalWeight=.5, meanProbability=1., observedRate=1.))
        self.assertTrue(all(b == dict(trials=0, totalWeight=0., meanProbability=None, observedRate=None)
                            for b in bins[1:9]))
        for key, gain in (("pre", 1.), ("band", .25), ("neutral", .25)):
            self.assertEqual(result["effects"][key], dict(gain=gain, interval=[gain, gain],
                                                          lower=1, tied=0, higher=0))

    def test_interleaved_people_unequal_trials_and_unequal_labels(self):
        # The second person contributes twice as many trials but still half the weight.
        who = np.array([0, 1, 1, 0, 1, 1], dtype=np.uint8)
        y = np.array([0, 1, 0, 1, 0, 0], dtype=np.int8)
        p = np.array([.1, .19, .9, .9, .9, .9])
        for value in (who, y, p):
            value.setflags(write=False)
        scores = dict(post=p, pre=np.full(6, .5), band=p)
        result = scoring.summarize(scores, y, who)
        post = result["models"]["post"]
        person = [.01, (.81**2 + 3*.9**2)/4]
        self.assertAlmostEqual(post["brier"], sum(person)/2)
        self.assertNotAlmostEqual(post["brier"], np.mean((p-y)**2))
        np.testing.assert_allclose(post["interval"], person, atol=1e-14, rtol=0)
        first, last = post["bins"][1], post["bins"][9]
        self.assertEqual(first["trials"], 2)
        self.assertEqual(first["totalWeight"], .375)
        self.assertAlmostEqual(first["meanProbability"], .13)
        self.assertAlmostEqual(first["observedRate"], 1/3)
        self.assertEqual(last["totalWeight"], .625)
        self.assertAlmostEqual(last["observedRate"], .4)
        self.assertEqual(result["effects"]["band"], dict(gain=0., interval=[0., 0.], lower=0, tied=2, higher=0))
        neutral = result["effects"]["neutral"]
        self.assertEqual(neutral, result["effects"]["pre"])
        self.assertEqual((neutral["lower"],neutral["tied"],neutral["higher"]), (1,0,1))
        np.testing.assert_allclose(neutral["interval"], [.25-person[1], .25-person[0]], atol=1e-14, rtol=0)
        self.assertLessEqual(result["checkMax"], 1e-12)

    def test_adjacent_float64_values_on_both_sides_of_every_boundary(self):
        values, expected = [0.], [[0.]] + [[] for _ in range(9)]
        for j in range(1, 10):
            edge = j/10
            before, after = np.nextafter(edge, 0.), np.nextafter(edge, 1.)
            values.extend([before, edge, after])
            expected[j-1].append(before)
            expected[j].extend([edge, after])
        values.append(1.)
        expected[9].append(1.)
        y = np.arange(len(values)) % 2
        report = scoring.summarize(same(values), y, np.zeros_like(y))
        for row, bucket in zip(report["models"]["post"]["bins"], expected, strict=True):
            self.assertEqual(row["trials"], len(bucket))
            self.assertAlmostEqual(row["totalWeight"], len(bucket)/len(values))
            self.assertAlmostEqual(row["meanProbability"], fsum(bucket)/len(bucket))

    def test_tie_threshold_is_inclusive_and_sign_refers_to_post(self):
        y = np.tile([0, 0, 0, 1], 3)
        who = np.repeat(np.arange(3), 4)
        pre, post = y.astype(float), y.astype(float)
        pre[0] = 2e-6
        self.assertEqual(pre[0]**2/4, 1e-12)
        pre[4] = post[8] = np.nextafter(pre[0], 1.)
        result = scoring.summarize(dict(pre=pre, post=post, band=post), y, who)
        row = result["effects"]["pre"]
        self.assertEqual((row["lower"], row["tied"], row["higher"]), (1, 1, 1))
        self.assertAlmostEqual(row["gain"], 1e-12/3, delta=1e-25)

    def test_all_six_intervals_use_same_seeded_person_draws_and_linear_percentiles(self):
        rng = np.random.default_rng(133)
        n = 9
        who = np.repeat(np.arange(n), np.arange(2, n+2))
        y = np.concatenate([np.arange(k) % 2 for k in range(2, n+2)])
        scores = {k:rng.random(len(y)) for k in ("post", "band", "pre")}
        result = scoring.summarize(scores, y, who)
        self.assertEqual(result, scoring.summarize(scores, y, who))
        draws = np.random.default_rng(742).integers(n, size=(10000, n)).tolist()
        self.assertTrue(any(len(set(d)) < n for d in draws))

        def check(values, record, key):
            ordered = sorted(fsum(values[i] for i in row)/n for row in draws)
            limits = [(ordered[249]+39*ordered[250])/40, (39*ordered[9749]+ordered[9750])/40]
            self.assertAlmostEqual(record[key], fsum(values)/n, delta=1e-12)
            np.testing.assert_allclose(record["interval"], limits, atol=1e-12, rtol=0)

        person = {"neutral":[.25]*n}
        for key, p in scores.items():
            person[key] = [fsum((float(v)-int(z))**2 for v,z in zip(p[who==i], y[who==i])) / (i+2)
                           for i in range(n)]
            check(person[key], result["models"][key], "brier")
        for key in ("neutral", "band", "pre"):
            changes = [a-b for a,b in zip(person[key], person["post"])]
            check(changes, result["effects"][key], "gain")

    def test_malformed_inputs_stop_before_draws(self):
        y, who = [1,0,0,1,1,0], [0,0,1,1,2,2]
        scores = same([.5]*6)
        invalid = [(None,y,who), ({},y,who), (dict(scores,other=[]),y,who),
                   (scores,[],[]), (scores,[[0,1]],who), (scores,y,who[:-1]),
                   (scores,y,[0,0,2,2,2,2]), (scores,y,[1,1,1,1,2,2]),
                   (scores,y,[0,0,1,1,-1,-1]), (scores,y,[0,0,0,1,1,0]),
                   (scores,y,np.array([0,0,1,1,2,2**64-1],dtype=np.uint64)),
                   (scores,np.array(y,float),who), (scores,np.array(y,bool),who),
                   (scores,y,np.array(who,float)), (scores,[1,0,2,1,0,1],who)]
        for bad in ([-.1]*6, [1.1]*6, [np.nan]*6, [np.inf]*6, [0]*6, [.5]*5,
                    np.ma.array([.5]*6, mask=[1,0,0,0,0,0]), np.ones(6,np.float32),
                    np.ones((6,1)), np.array([.5]*6,dtype=object)):
            invalid.append((dict(scores, band=bad), y, who))
        with patch.object(np.random, "default_rng", side_effect=AssertionError("invalid input reached bootstrap")):
            for i, args in enumerate(invalid):
                with self.subTest(i=i), self.assertRaises(ValueError):
                    scoring.summarize(*args)

    def test_independent_replay_detects_interior_draw_bin_and_endpoint_drift(self):
        def calculate():
            return scoring.summarize(same([0.,1.]), [0,1], [0,0])
        original = np.einsum

        def shift(error):
            def shifted(*args):
                values = original(*args)
                values[3100] += error
                return values
            return shifted

        with patch.object(np, "einsum", shift(2e-13)):
            self.assertAlmostEqual(calculate()["checkMax"], 2e-13, delta=1e-16)
        with patch.object(np, "einsum", shift(2e-12)), self.assertRaises(ValueError):
            calculate()
        with patch.object(np, "quantile", return_value=np.array([0.,.1])), self.assertRaises(ValueError):
            calculate()
        with patch.object(np, "searchsorted", return_value=np.array([0,8])), self.assertRaises(ValueError):
            calculate()


if __name__ == "__main__":
    unittest.main()
