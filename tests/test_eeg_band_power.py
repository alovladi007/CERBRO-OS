"""Generated arrays only. Exercise the fixed EEG comparator without study files."""
import math
import os
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

if __name__ == "__main__":
    for name in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS",
                 "NUMEXPR_NUM_THREADS", "BLIS_NUM_THREADS", "VECLIB_MAXIMUM_THREADS"):
        os.environ[name] = "1"

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_band_power as model


def pulses(levels):
    x = np.zeros((len(levels), 10, 320), dtype=np.float32)
    x[:, 0, 159] = levels
    x[:, 0, 160] = -np.asarray(levels)
    return x


def balanced_solution(n):
    # Three active powers vary together. Each standardized feature is -1
    # or 1. By symmetry all slopes equal b and the intercept is zero.
    # The slope equation for SUM loss is 10 b = n/(1+exp(3 b)).
    low, high = 0., n/10
    for _ in range(100):
        b = (low+high)/2
        if 10*b < n/(1+math.exp(3*b)):
            low = b
        else:
            high = b
    return (low+high)/2


class BandPower(unittest.TestCase):
    def test_analytic_two_sample_power_order_floor_and_demeaning(self):
        # A bipolar pulse at the center has zero mean. The symmetric
        # Hanning taper gives both samples the same amplitude multiplier.
        levels = np.arange(1, 11, dtype=np.float32)/4
        x = np.zeros((3, 10, 320), dtype=np.float32)
        x[:2, :, 159] = levels
        x[:2, :, 160] = -levels
        x[1] += 2.5
        x[2] = x[0]*1e-10
        taper = (1-math.cos(2*math.pi*159/319))/2
        single = [math.fsum(4*taper**2*math.sin(math.pi*k/320)**2 for k in range(a, b))
                  for a, b in ((16, 24), (24, 40), (40, 60))]
        expected = [math.log(float(a)**2*b) for a in levels for b in single]
        features, error = model._features(x)
        self.assertEqual(features.shape, (3, 30))
        self.assertEqual(features.dtype, np.float64)
        self.assertLess(error, 1e-10)
        np.testing.assert_allclose(features[:2], [expected, expected], atol=1e-12, rtol=0)
        np.testing.assert_allclose(features[2], math.log(1e-12), atol=1e-13, rtol=0)

    def test_population_scaling_sum_loss_and_unweighted_slopes(self):
        target = pulses([1., 2., 4.])
        for n in (12, 24):
            levels = [1., 4.]*(n//2)
            train = pulses(levels)
            labels = np.arange(n) % 2
            probs, checks = model.predict(train, labels, target)
            b = balanced_solution(n)
            expected = [1/(1+math.exp(-3*b*z)) for z in [-1, 0, 1]]
            np.testing.assert_allclose(probs, expected, atol=1e-9, rtol=0)
            self.assertEqual(checks["constantFeatures"], 27)
            self.assertGreater(checks["iterations"], 0)

    def test_unpenalized_intercept_and_both_sides_of_development_cutoff(self):
        scale = np.array([0., np.nextafter(1e-12, 0.), 1e-12, 2e-12])
        transformed = model._standardize(np.ones((1, 4)), np.zeros(4), scale)
        np.testing.assert_array_equal(transformed, [[0., 0., 1e12, 5e11]])
        train = pulses([3.]*17)
        labels = np.zeros(17, dtype=np.float32)
        labels[:3] = 1.
        rng = np.random.default_rng(417)
        target = rng.standard_normal((7, 10, 320), dtype=np.float32)
        p, checks = model.predict(train, labels, target)
        np.testing.assert_allclose(p, 3/17, atol=1e-13, rtol=0)
        self.assertEqual(checks["constantFeatures"], 30)
        self.assertEqual(checks["iterations"], 0)

    def test_opposite_labels_on_identical_windows_have_a_stationary_zero_solution(self):
        rng = np.random.default_rng(8001)
        rows = rng.standard_normal((15, 10, 320), dtype=np.float32)
        x = np.concatenate([rows, rows])
        y = np.repeat([0., 1.], len(rows))
        p, checks = model.predict(x, y, rows[::-1])
        np.testing.assert_array_equal(p, np.full(len(rows), .5))
        self.assertEqual(checks["constantFeatures"], 0)
        self.assertEqual(checks["iterations"], 0)
        self.assertLess(checks["gradientMax"], 1e-10)

    def test_deterministic_read_only_noncontiguous_windows_and_no_target_fitting(self):
        rng = np.random.default_rng(715)
        x = rng.standard_normal((41, 10, 640), dtype=np.float32)[:, :, ::2]
        y = (np.arange(21) % 3 == 1).astype(np.uint8)
        x.flags.writeable = y.flags.writeable = False
        train, target = x[:21], x[21:]
        p, c = model.predict(train, y, target)
        again, checks = model.predict(train, y, target)
        self.assertEqual(p.dtype, np.float64)
        self.assertEqual(p.shape, (20,))
        self.assertTrue(((0 <= p) & (p <= 1)).all())
        self.assertEqual(checks, c)
        np.testing.assert_array_equal(again, p)
        self.assertEqual(set(c), {"featureMax", "gradientMax", "probabilityMax", "iterations", "constantFeatures"})
        for key in ("featureMax", "gradientMax", "probabilityMax"):
            self.assertIs(type(c[key]), float)
            self.assertTrue(0 <= c[key] <= 1e-7)
        self.assertIs(type(c["constantFeatures"]), int)
        self.assertIs(type(c["iterations"]), int)
        self.assertEqual(c["constantFeatures"], 0)
        subset, _ = model.predict(train, y, target[[19, 3, 0]])
        np.testing.assert_allclose(subset, p[[19, 3, 0]], atol=1e-13, rtol=0)
        complement, _ = model.predict(train, 1-y, target)
        np.testing.assert_allclose(complement, 1-p, atol=1e-10, rtol=0)

    def test_every_feature_and_target_probability_get_independent_checks(self):
        x = pulses([1., 4.]*9)
        y = np.arange(len(x)) % 2
        target = pulses([2.]*17)
        direct = model._direct
        for last in (x[-1:], target[-1:]):
            def tamper(batch):
                value = direct(batch)
                if np.shares_memory(batch, last):
                    value[-1, -1] += 1e-6
                return value

            with patch.object(model, "_direct", tamper), self.assertRaisesRegex(ValueError, "Fourier"):
                model.predict(x, y, target)
        # Target level 2 is the log midpoint. Change only its independent
        # prediction, leaving training scores and both fitted models intact.
        score = model._score

        def altered(values, b):
            logits = score(values, b)
            if len(values) == 1:
                logits[0] += 1.
            return logits

        with patch.object(model, "_score", altered), self.assertRaisesRegex(ValueError, "prediction"):
            model.predict(x, y, target)

    def test_solver_failures_and_false_success_fail_closed(self):
        x, y = pulses([1., 4.]*5), np.arange(10) % 2
        for success, message in [(False, "fit failed"), (True, "gradient")]:
            result = SimpleNamespace(success=success, x=np.zeros(31))
            with patch.object(model, "root", return_value=result), self.assertRaisesRegex(ValueError, message):
                model.predict(x, y, x[:2])
        with patch.object(np.linalg, "solve", return_value=np.zeros(31)), self.assertRaisesRegex(ValueError, "Newton"):
            model.predict(x, y, x[:2])

    def test_shapes_types_nonfinite_and_both_class_support(self):
        x = pulses([1., 2., 3., 4.])
        y = np.array([0, 1, 1, 0])
        bad = x.copy()
        bad[-1, 9, -1] = np.nan
        for windows in (x[:, None], x[:0], x[:, :9], x[:, :, :-1], x.astype(float), np.ma.array(x), bad):
            with self.assertRaises(ValueError):
                model.predict(windows, y, x)
            with self.assertRaises(ValueError):
                model.predict(x, y, windows)
        for labels in (y[:, None], y[:-1], np.ones(4), np.zeros(4), y*2, 2*y-1, np.ma.array(y),
                       y.astype(str), np.array([0., 1., np.nan, 0.]), np.array([0., 1., .01, 0.])):
            with self.assertRaises(ValueError):
                model.predict(x, labels, x)


if __name__ == "__main__":
    unittest.main()
