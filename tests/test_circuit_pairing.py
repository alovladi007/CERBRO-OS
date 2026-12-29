"""Independent tiny graphs for the participant pairing estimands. No study inputs."""
from itertools import permutations
import math
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import circuit_pairing as p


def metric(e, f):
    """Pure Python reference, list of matrices in source / destination order."""
    def distance(a, b):
        return sum(abs(x-y) for col, other in zip(a, b) for x, y in zip(col, other))/(2*len(a))

    def peer(target):
        return [[sum(f[k][s][d] for k in range(n) if k != target)/(n-1)
                 for d in range(len(f[0]))] for s in range(len(f[0]))]

    n = len(e)
    matched = math.fsum(distance(e[i], f[i]) for i in range(n))/n
    scrambled = math.fsum(distance(e[i], f[j]) for i, j in permutations(range(n), 2))/(n*(n-1))
    template = math.fsum(distance(peer(i), f[i]) for i in range(n))/n
    return [matched, scrambled, template, scrambled-matched, template-matched]


def generated(n, seed):
    rng = np.random.default_rng(seed)
    a = rng.exponential(size=(2, n, 3, 3))
    return a/a.sum(axis=2, keepdims=True)


def independent(a):
    return metric(*a.transpose(0, 1, 3, 2).tolist())


def compare(a):
    return p.compare(*a, dict(distanceMax=0., templateMax=0.))


class Pairing(unittest.TestCase):
    def test_contract(self):
        self.assertTrue(p.controls())
        deps, files, lock = p.locks()
        self.assertEqual(len(files), 4)
        self.assertEqual(len(deps), 12)
        self.assertRegex(lock, r"^[a-f0-9]{64}$")
        with patch.object(p, "MODEL", "0"*64):
            with self.assertRaises(p.cc.Stop):
                p.locks()

    def test_distances_and_reordered_targets(self):
        for n in (2, 4, 7):
            a = generated(n, 5+n)
            original = compare(a)
            np.testing.assert_allclose(list(original.values()), independent(a), atol=1e-14, rtol=0)
            self.assertEqual(list(original), ["paired", "mismatched", "template", "primary", "secondary"])
            for b in (a[:, ::-1], a[:, :, ::-1, ::-1]):
                np.testing.assert_allclose(list(compare(b).values()), independent(a), atol=1e-14, rtol=0)

    def test_references_averaged_in_the_correct_order(self):
        # The middle target exactly equals the template, but has distance
        # .5 to either of its two donors. A mean of distances gives the wrong answer.
        q = np.array([0., .5, 1.])
        m = np.repeat(np.stack([q, 1-q], axis=1)[:, :, None], 2, axis=2)
        result = compare(np.stack([m, m]))
        self.assertEqual(result["paired"], 0.)
        self.assertEqual(result["mismatched"], 2/3)
        self.assertEqual(result["template"], .5)
        self.assertEqual(result["primary"], 2/3)
        self.assertEqual(result["secondary"], .5)
        wrong = compare(np.stack([m[::-1], m]))
        self.assertAlmostEqual(wrong["primary"], -1/3)
        self.assertAlmostEqual(wrong["secondary"], -1/6)

    def test_equal_center_and_fixed_weight_jackknife(self):
        sizes = [3, 5, 8, 4]
        arrays = [generated(n, n*15) for n in sizes]
        rows = [dict(people=n, means=compare(a)) for n, a in zip(sizes, arrays)]
        summary = p.summarize(rows, 1)
        estimates = [[compare(np.delete(a, i, axis=1)) for i in range(a.shape[1])] for a in arrays]
        result = p.jackknife(summary, estimates)
        all_estimates = np.array([independent(a) for a in arrays])
        np.testing.assert_allclose(list(summary["equalGroup"].values()), all_estimates.mean(axis=0), atol=1e-14, rtol=0)
        np.testing.assert_allclose(list(summary["equalPerson"].values()),
                                   np.average(all_estimates, weights=sizes, axis=0), atol=1e-14, rtol=0)
        self.assertEqual(result["deletions"], sum(sizes))
        # Recompute all four groups for each deletion. No shared distances.
        deleted = [[np.mean([independent(np.delete(a, i, axis=1) if site == site2 else a)
                             for site2, a in enumerate(arrays)], axis=0)
                    for i in range(n)] for site, n in enumerate(sizes)]
        for k, j in (("primary", 3), ("secondary", 4)):
            value = all_estimates[:, j].mean()
            groups = [np.asarray(x)[:, j] for x in deleted]
            terms = [np.var(group)*(len(group)-1) for group in groups]
            np.testing.assert_allclose(result[k]["contributions"], terms, atol=1e-15, rtol=0)
            np.testing.assert_allclose(result[k]["deletionMeans"], [g.mean() for g in groups], atol=1e-15, rtol=0)
            self.assertAlmostEqual(result[k]["standardError"], np.sqrt(sum(terms)))
            np.testing.assert_allclose(result[k]["interval"], value+np.array([-1, 1])*1.959963984540054*np.sqrt(sum(terms)),
                                       atol=1e-14, rtol=0)
        estimates[0].pop()
        with self.assertRaises(p.cc.Stop):
            p.jackknife(summary, estimates)

    def test_invalid_probabilities_or_inconsistent_distance(self):
        for value in [np.nan, np.inf, -.1, 2.]:
            a = generated(3, 4)
            a[0, -1, -1, -1] = value
            with self.assertRaises(p.cc.Stop):
                compare(a)
        with self.assertRaises(p.cc.Stop):
            compare(generated(1, 2))
        with patch.object(p, "cdist", return_value=np.zeros((3, 3))):
            with self.assertRaises(p.cc.Stop):
                compare(generated(3, 4))

    def test_malformed_support_and_unexpected_code_stop_before_analysis(self):
        with self.assertRaises(p.cc.Stop):
            p.analyze(p.cc.Cohort(np.array([0]), np.zeros((1, 5*2278)), np.zeros((1, 2278))))
        with patch.object(p.cc, "runtime", return_value={}), patch.object(p.cc, "readers") as readers:
            with self.assertRaises(p.cc.Stop):
                p.run(Path("/unavailable"), "1"*64)
            readers.assert_not_called()


if __name__ == "__main__":
    unittest.main()
