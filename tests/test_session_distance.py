"""Generated examples and public code commitments. No research input is opened."""
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import session_distance as s


def triples(n=8):
    rng = np.random.Generator(np.random.PCG64(4240))
    return tuple(s.relative(rng.uniform(.3, 2.2, (n, 3))) for _ in range(2))


def generated_signals(edges):
    """Generated only. Joint layout mirrors the required 26-person staging format."""
    rng = np.random.Generator(np.random.PCG64(71))
    sizes = [3]*22+[2]*3+[3]
    data = {k: [rng.normal(size=(n, bands*edges)) for n in sizes]
            for k, bands in (("eeg", 5), ("fmri", 1))}
    return data, sizes


class SourceTests(unittest.TestCase):
    def test_pinned_public_sources_and_isolated_reader_modules(self):
        self.assertEqual(s.PROTOCOL, "4a5aece194f83b8f11b38603baefba9e8f8afb67")
        self.assertEqual(s.PLAN_SHA, "e20cdbe6e94f2d33f1484de26c5240f1896eacf740a2ef3810b91502862ae13a")
        locked = s.pins()
        self.assertEqual(len(locked), 11)
        self.assertEqual(locked[s.HERE.name], sha256(s.HERE.read_bytes()).hexdigest())
        earlier, separate = s.readers()
        self.assertEqual(earlier.manifest()[s.NAME], s.FILE)
        self.assertEqual(separate.REPEAT, s.SITE)
        with patch.object(s, "PLAN_SHA", "f"*64), self.assertRaises(s.Stop):
            s.pins()
        with patch.object(s, "MODULES", s.MODULES[:-1]), self.assertRaises(s.Stop):
            s.pins()
        with TemporaryDirectory() as folder, patch.object(earlier, "load_group") as first:
            with self.assertRaises(ValueError):
                s.read(Path(folder).resolve(), earlier, separate)
            first.assert_not_called()

    def test_nonempty_unique_identifiers_order_and_required_triplets(self):
        sizes = [3]*23+[2]*3
        sessions = [(f"generated-{i}", tuple(f"label-{j}" for j in range(n))) for i, n in enumerate(sizes)]
        labels = [(s.SITE, *a) for a in sessions]
        s.check_layout(sessions, labels, sizes)
        for key in ((" ", sessions[0][1]), ("generated-1", sessions[0][1]), ("x", ("a", "b", " b ")),
                    ("x", ("", "a", "b")), ("x", ("z", "y"))):
            with self.assertRaises(s.Stop):
                s.check_layout([key]+sessions[1:], [(s.SITE, *key)]+labels[1:], sizes)
        with self.assertRaises(s.Stop):
            s.check_layout(sessions, labels[::-1], sizes)
        with self.assertRaises(s.Stop):
            s.check_layout(sessions, labels, [3]*26)
        members = list(s.MEMBERS.values())
        s.check_roster(members)
        for bad in (members[:-1], members+[members[0]], members[:-1]+[members[0]], members+["extra"]):
            with self.assertRaises(s.Stop):
                s.check_roster(bad)

    def test_two_reader_comparison_full_dimensions_and_duplicate_checks(self):
        data, sizes = generated_signals(s.EDGES)
        paired = np.empty((75, 2, s.EDGES))
        for j, (eeg, fmri) in enumerate(zip((v for p in data["eeg"] for v in p),
                                           (v for p in data["fmri"] for v in p), strict=True)):
            paired[j] = eeg.reshape(5, -1)[2], fmri
        s.check_vectors(data, sizes, paired)
        for channel in (0, 1):
            paired[2, channel, 0] += 1
            with self.assertRaisesRegex(s.Stop, "Reader disagreement"):
                s.check_vectors(data, sizes, paired)
            paired[2, channel, 0] = (data["eeg"][0][2, 2*s.EDGES] if channel == 0 else data["fmri"][0][2, 0])
        for key in ("fmri", "eeg"):
            array = data[key][0]
            saved = array[1].copy()
            array[1] = array[0]
            with self.assertRaisesRegex(s.Stop, "Duplicate"):
                s.check_vectors(data, sizes, paired)
            array[1] = saved
            array[1, :s.EDGES] = 5
            with self.assertRaisesRegex(s.Stop, "Invalid measurement"):
                s.check_vectors(data, sizes, paired)
            array[1] = saved

    def test_original_mean_uses_all_26_then_only_complete_triplets(self):
        data, sizes = generated_signals(11)
        means = {key: np.mean([np.mean([np.mean((a-b)**2) for a, b in combinations(person, 2)])
                              for person in rows]) for key, rows in data.items()}
        with self.assertRaisesRegex(s.Stop, "Prior repeatability"):
            s.prepare(data)
        with patch.object(s, "BASELINE", means):
            raw, pattern, recovered = s.prepare(data)
        for index, key in enumerate(("eeg", "fmri")):
            self.assertAlmostEqual(means[key], recovered[key])
            self.assertEqual(raw[index].shape, (23, 3))
            self.assertEqual(pattern[index].shape, (23, 3))
            expected = [s.distances(person) for person, n in zip(data[key], sizes) if n == 3]
            np.testing.assert_allclose(raw[index], s.relative(expected))
            np.testing.assert_allclose(pattern[index].mean(axis=1), 1.)


class AlgebraTests(unittest.TestCase):
    def test_protocol_controls(self):
        result = s.controls()
        self.assertEqual(result["rejectedInvalidInputs"], 5)
        self.assertTrue(all(result.values()))

    def test_pair_order_and_per_band_correlation_distances(self):
        block = np.array([[0., 1., 3.], [1., 1., 0.], [2., 3., 1.]])
        np.testing.assert_allclose(s.distances(block), [10/3, 4., 2.])
        self.assertEqual(len(s.distances(block[:2])), 1)
        rng = np.random.default_rng(320)
        values = rng.normal(size=(3, 5, 19))
        expected = [np.mean([1-np.corrcoef(a[k], b[k])[0, 1] for k in range(5)])
                    for a, b in combinations(values, 2)]
        shift = rng.normal(size=(3, 5, 1))
        weights = rng.uniform(.2, 2., size=(3, 5, 1))
        for array in (values, shift+values*weights):
            np.testing.assert_allclose(s.distances(array.reshape(3, -1), 5, True), expected, atol=1e-12)
        with self.assertRaises(s.Stop):
            s.distances(np.ones((3, 15)), 5, True)
        for invalid in ([[1., -1., 2.]], [[1., np.nan, 1.]], [[0., 0., 0.]], [[1., 2.]]):
            with self.assertRaises(s.Stop):
                s.relative(invalid)
        np.testing.assert_allclose(s.relative([[.2, .2, .2], [100., 100., 100.]]),
                                   np.ones((2, 3)), rtol=0, atol=1e-15)

    def test_masked_folds_match_an_independent_augmented_least_squares_design(self):
        x, y = triples()
        weights = np.array([[1]*8, [3, 2, 1, 0, 1, 0, 0, 1], [1, 3, 0, 1, 0, 3, 0, 0]])
        output = s.fit(x, y, weights)
        for index, w in enumerate(weights):
            expanded = np.repeat(np.arange(len(w)), w)
            s.verify_fit(output, x, y, w, index)
            for held in np.unique(expanded):
                train = expanded[expanded != held]
                design = np.column_stack((np.tile(np.eye(3), (len(train), 1)), x[train].ravel()))
                coeff = np.linalg.lstsq(design, y[train].ravel(), rcond=None)[0]
                np.testing.assert_allclose(output.predictions[index, held, 1], coeff[:3]+coeff[3]*x[held],
                                           atol=1e-12)
                self.assertAlmostEqual(output.slopes[index, held], coeff[3], places=12)
                self.assertNotIn(held, train)
                replacement = y.copy()
                replacement[held] = [0., 3., 0.]
                changed = s.fit(x, replacement, weights)
                np.testing.assert_array_equal(output.predictions[index, held], changed.predictions[index, held])
                self.assertEqual(output.slopes[index, held], changed.slopes[index, held])
            self.assertTrue(np.all(output.predictions[index, w == 0] == 0))
            sig = output.losses[index, expanded].mean(axis=0)
            np.testing.assert_allclose(output.scores[index, :3], sig)
            self.assertAlmostEqual(output.scores[index, 3], 1-sig[1]/sig[0])
            self.assertAlmostEqual(output.scores[index, 4], sig[0]-sig[1])

    def test_coupling_without_clipping_and_pair_ranking_ties(self):
        k = np.arange(-3, 4)[:, None]
        x = 1 + k*np.array([.05, -.05, 0.])
        y = 1-3*(x-1)
        outcome = s.point(x, y)
        self.assertAlmostEqual(outcome["slopes"]["mean"], -3.)
        self.assertEqual(outcome["slopes"]["negative"], 7)
        self.assertAlmostEqual(outcome["metrics"]["gain"], 1.)
        self.assertEqual(outcome["largestPair"]["actualTies"], 1)
        self.assertAlmostEqual(outcome["largestPair"]["positionPlusEeg"]["credits"], 6+1/3)
        # The extreme held predictor is allowed to extrapolate below zero.
        x[-1] = [2., .5, .5]
        extrapolate = s.fit(x, y, np.ones((1, 7), int))
        self.assertLess(extrapolate.predictions[0, -1, 1].min(), 0.)
        tied = np.array([[1., 1., 1.], [1.5, 1.5, 0.], [0., 1., 1.+.5e-12], [0., 1., 1.+2e-12]])
        actual = np.tile([0., .5, 2.5], (4, 1))
        result, predicted, real = s.credit(tied, actual)
        np.testing.assert_allclose(result, [1/3, 0, .5, 1])
        self.assertEqual((predicted, real), (3, 0))

    def test_degenerate_training_folds_and_scores_stop(self):
        x, y = triples()
        flat = np.tile([.5, 1., 1.5], (len(x), 1))
        weights = np.ones((1, len(x)), int)
        for a, b in ((flat, y), (x, flat), (x, np.ones_like(y))):
            with self.assertRaises(s.Stop):
                s.fit(a, b, weights)
        with self.assertRaises(s.Stop):
            s.fit(x, y, np.array([[1, 0, 2, 0, 0, 0, 0, 0]]))


class InferenceTests(unittest.TestCase):
    def test_bootstrap_seeds_refits_multiplicities_and_quantiles(self):
        x, y = triples(23)
        draws, rejected = s.bootstrap_draws(23, 70)
        self.assertEqual(rejected, 0)
        rng = np.random.Generator(np.random.PCG64(3905121))
        reference = np.stack([np.bincount(rng.integers(0, 23, 23), minlength=23) for _ in range(70)])
        np.testing.assert_array_equal(draws, reference)
        self.assertGreater(draws.max(), 1)
        observed = s.bootstrap(x, y, draws)
        scores = np.stack([s.direct(x, y, w).scores for w in draws])
        for j, key in enumerate(s.METRICS[:5]):
            np.testing.assert_allclose(observed[key], np.percentile(scores[:, j], [2.5, 97.5]), atol=1e-12)
        with patch.object(s, "BATCH", 11):
            self.assertEqual(observed, s.bootstrap(x, y, draws))
        with self.assertRaisesRegex(s.Stop, "Bootstrap rejection"):
            s.bootstrap_draws(2, 1)

    def test_order_preserving_permutation_and_upper_tail(self):
        x, y = triples()
        rng = np.random.Generator(np.random.PCG64(3905122))
        weights = np.ones(8, int)
        scores = np.array([s.direct(x[rng.permutation(8)], y, weights).scores[3] for _ in range(65)])
        threshold = scores[3]
        expected = int(np.sum(scores >= threshold-1e-12))
        actual = s.shuffle(x, y, threshold, draws=65)
        self.assertEqual(actual["atLeast"], expected)
        self.assertEqual(actual["upperTail"], (expected+1)/66)
        self.assertAlmostEqual(actual["mean"], scores.mean(), places=12)
        np.testing.assert_allclose(actual["quantiles"], np.percentile(scores, [2.5, 50, 97.5]), atol=1e-12)
        self.assertEqual(s.shuffle(x, y, 2, draws=65)["upperTail"], 1/66)

    def test_prespecified_screen_is_conjunctive(self):
        for lower, gain, tail in ((.001, .01, .05), (0., .5, .001), (.01, 0., 0.), (.3, .2, .05001)):
            result = s.screen(dict(conditional95=dict(gain=[lower, .1]), metrics=dict(eegOverEqual=gain)),
                              dict(upperTail=tail))
            self.assertEqual(result["passed"], lower > 0 and gain > 0 and tail <= .05)

    def test_generated_aggregate_contains_no_vectors_or_identifiers(self):
        primary, pattern = triples(23), triples(23)
        with patch.object(s, "BOOT", 42), patch.object(s, "SHUFFLES", 43), patch.object(s, "budget"):
            result = s.analyze(primary, pattern)
        raw = s.encode(result)
        self.assertLess(len(raw), 10_000)
        self.assertTrue(raw.endswith(b"\n"))
        self.assertEqual(json.loads(raw), result)
        self.assertNotRegex(raw.decode(), r"personId|SubjectID|sessions?Key|predictions|/workspace/|\.mat")
        self.assertEqual(result["permutation"]["draws"], 43)
        self.assertEqual(result["bootstrap"]["draws"], 42)
        self.assertEqual(result["primary"], result["patternSensitivity"])
        with self.assertRaises(s.Stop):
            s.encode({"extra": "x"*16000+"y"*500})
        with self.assertRaises(ValueError):
            s.encode({"invalid": np.nan})

    def test_resource_limits(self):
        for peak, cpu in ((180*1024, 0), (1024, 181)):
            usage = SimpleNamespace(ru_maxrss=peak, ru_utime=cpu, ru_stime=0)
            with patch.object(s.resource, "getrusage", return_value=usage), self.assertRaises(s.Stop):
                s.budget()


if __name__ == "__main__":
    unittest.main()
