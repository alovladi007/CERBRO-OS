"""Generated timings and public aggregate checks only. No study data or real replay."""
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import dallas_timing as study
import dallas_forecast as f
import numpy as np


def histories(n, seed):
    rng = np.random.default_rng(seed)
    age = rng.uniform(20., 80., n)
    recall = rng.integers(0, 13, size=(n, 2))
    volume = rng.uniform(3., 7., size=(n, 2))
    years = rng.uniform(1., 7., size=(n, 2))
    return np.column_stack([age, age+years[:, 0], recall, volume, years])


def generated_pass(change=0, bad_gap=False):
    """The timing keys and third-wave tables raise if used before issue."""
    keys = {str(i) for i in range(464)}
    train, test = f.tables.split(keys)
    early = set(train[:154]) | set(test[:108])
    observed = set(test[:74]), set(test[:67]+test[74:76])
    issued = False

    class Row(dict):
        def __getitem__(self, key):
            if key in f.GAPS and not issued:
                raise AssertionError("Future interval before forecast")
            return super().__getitem__(key)

    def roster(_):
        people = {}
        for key in keys:
            age = 21+int(key)%55
            c, h = ("5.305" if key in observed[0] else "never"), ("5.08" if key in observed[1] else "never")
            if key == test[0]:
                c = "0" if bad_gap else str(5.305+change)
            people[key] = Row(AgeCog_W1=str(age), AgeCog_W2=str(age+4), CogW1toW2="4",
                              MRIW1toW2="3.9", CogW2toW3=c, MRIW2toW3=h)
        return (train, test), people

    def project(_, universe, recall, waves):
        if 3 in waves and not issued:
            raise AssertionError("Future target before forecast")
        rows = {}
        for w in waves:
            if recall:
                records = {}
                for k in universe:
                    if w == 1 and k not in early:
                        records[k] = ("1", "NA")
                    elif w == 3 and k not in observed[0]:
                        records[k] = ("2", "xx")
                    else:
                        records[k] = ("1", str((int(k)+w+(change if w == 3 else 0)) % 13))
                rows["Episodic Memory", w] = records
            else:
                rows["SubcorticalVolume", w] = {
                    k: ("1", str(2500+int(k)+w), "2500") if w != 3 or k in observed[1]
                    else ("2", "xx", "xx") for k in universe}
                if w == 1:
                    rows["GlobalVariables", 1] = {k: ("1", "1000000") for k in universe}
        return rows, {}

    real_issue = study.issue

    def freeze(*args):
        nonlocal issued
        self_contained = real_issue(*args)
        issued = True
        return self_contained

    prior = {"inventory": {}, "allocation": {"roster": 464,
              "development": dict(assigned=278, incompleteMeasures=124, ageOrInterval=0, eligible=154),
              "evaluation": dict(assigned=186, incompleteMeasures=78, ageOrInterval=0, eligible=108)},
             "outcomes": {name: dict(issued=108, observed=n, observedWithInterval=n, missing=108-n, medianYears=t)
                          for name, n, t in (("C", 74, 5.305), ("H", 69, 5.08))}}
    prior["coverage"] = {"evaluationEligibleW3": {
        "C": f.frequencies(["usable"]*74+["nonreturn"]*34),
        "H": f.frequencies(["usable"]*69+["nonreturn"]*39),
        "bothUsable": 67, "reportedReturnFlagsDiffer": 9}}
    files = {key: None for key in (f.source.ROSTER, f.source.AMENDED, f.source.IMAGING)}
    with patch.object(f.tables, "roster", roster), patch.object(f.tables, "project", project), patch.object(
            study, "issue", freeze):
        return study.prepare(f, files, prior)


class TimingTests(unittest.TestCase):
    def test_no_future_inputs_or_leakage_and_one_modality_missing(self):
        original = generated_pass()
        altered = generated_pass(change=2)
        for k in range(3):
            np.testing.assert_array_equal(original[k], altered[k])
        self.assertFalse(np.array_equal(original[3], altered[3], equal_nan=True))
        self.assertFalse(np.array_equal(original[4], altered[4], equal_nan=True))
        targets, gaps = original[3:]
        self.assertTrue(np.isnan(gaps[70, 1]) and np.isfinite(targets[70, 0]))
        self.assertTrue(np.isnan(gaps[75, 0]) and np.isfinite(targets[75, 1]))
        self.assertEqual(np.isfinite(gaps).all(axis=1).sum(), 67)
        with self.assertRaisesRegex(study.Blocked, "duration"):
            generated_pass(bad_gap=True)

    def test_raw_rate_is_not_inferred_from_clipped_issued_values(self):
        train = histories(32, 72)
        test = histories(18, 19)
        train[:, 2:4] = (0, 4)
        train[:, 6] = 1
        train[:, 0] = 42
        test[:, 3] = 11
        fixed = study.issue(f, train[None], test, 1)
        self.assertTrue(np.all(fixed[0, :, 0] == 4))
        self.assertTrue(np.all(f.forecast(train, test, 0)[:, 4] == 12))
        self.assertTrue(np.all(test[:, 3]+.1*fixed[0, :, 0] == 11.4))
        with patch.object(study, "augmented", return_value=np.zeros(len(test))):
            with self.assertRaisesRegex(study.Blocked, "numericalAgreement"):
                study.issue(f, train[None], test, 1)
        train[0, 6] = 0
        with self.assertRaisesRegex(study.Blocked, "history"):
            study.issue(f, train[None], test, 1)

    def test_exact_two_person_example_opposite_sign_and_later_time_shift(self):
        x = np.zeros(2)
        r = np.ones((1, 2))
        y = np.array([1., 3.])
        w = np.ones((1, 2), dtype=int)
        pairs, margin = study.weights(w)
        matched = study.evaluate(x, r, y, y, 12., pairs, margin)[0]
        np.testing.assert_allclose(matched, [.5, -2., 0., -2., -.5, -2.5])
        swapped = study.evaluate(x, r, y, y[::-1], 12., pairs, margin)[0]
        self.assertEqual(swapped[3], 2.)
        tied = study.evaluate(x, r, y, np.array([2., 2.]), 12., pairs, margin)[0]
        self.assertEqual(tied[3], 0.)
        self.assertEqual(tied[4], tied[5])
        self.assertNotEqual(tied[5], 0.)
        for gap in [y, y[::-1], np.full_like(y, 5.)]:
            np.testing.assert_array_equal(study.evaluate(x, r*0., y, gap, 12., pairs, margin), np.zeros((1, 6)))

    def test_repeated_recipients_cannot_be_donors_even_when_a_different_copy(self):
        weights = np.array([[2, 1, 1, 0]])
        pairs, margin = study.weights(weights)
        np.testing.assert_array_equal(pairs[0], [[0, 2, 2, 0], [2, 0, 1, 0], [2, 1, 0, 0], [0, 0, 0, 0]])
        np.testing.assert_array_equal(margin[0], [4, 3, 3, 0])
        self.assertEqual(int(pairs.sum()), 10)
        current = np.array([12., 5., 9., 0.])
        gaps = np.array([3., 4., 4., 2.])
        truth = np.array([0., 0., 11., 10.])
        rates = np.array([[2., -1.5, .25, .5]])
        actual = study.evaluate(current, rates, truth, gaps, 12., pairs, margin)
        copied = [0, 0, 1, 2]
        def scalar(i, t):
            pred = max(0, min(12, current[i]+rates[0, i]*t))
            return abs(pred-truth[i])-abs(current[i]-truth[i])
        expected = np.mean([[scalar(i, 4.5), scalar(i, gaps[i]), scalar(i, gaps[j])]
                            for i in copied for j in copied if i != j], axis=0)
        np.testing.assert_allclose(actual[0, :3], expected)
        for invalid in [np.array([[7, 0, 0]]), np.array([[1, -1]]), np.array([[1., 1.]]), np.array([[110, 1]])]:
            with self.assertRaises(study.Blocked):
                study.weights(invalid)

    def test_endpoint_specific_masks_and_constant_horizon_negative_control(self):
        train, test, frozen, targets, gaps = generated_pass()
        w = np.ones((1, len(test)), dtype=int)
        result = study.score(test, frozen, targets, gaps, w, 1)
        np.testing.assert_allclose(result[..., 3], 0., atol=1e-12)
        np.testing.assert_allclose(result[..., 4], result[..., 5], atol=1e-12)
        fixed = np.where(np.isfinite(gaps), 4.5, np.nan)
        np.testing.assert_allclose(study.score(test, frozen, targets, fixed, w, 1)[..., 3:], 0., atol=1e-12)
        gaps[75, 0] = 4.
        with self.assertRaisesRegex(study.Blocked, "timingMask"):
            study.score(test, frozen, targets, gaps, w, 1)
        gaps[75, 0] = np.nan
        w[0, :] = 0
        w[0, 70] = 108
        with self.assertRaisesRegex(study.Blocked, "noDonors"):
            study.score(test, frozen, targets, gaps, w, 1)

    def test_sample_whole_histories_refit_and_recompute_pairs_in_both_outcomes(self):
        train, test = histories(28, 10), histories(24, 90)
        rng = np.random.default_rng(19)
        gaps = rng.uniform(1., 7., (24, 2))
        targets = np.column_stack([rng.integers(13, size=24), rng.uniform(2., 8., 24)])
        gaps[2, 0] = targets[2, 0] = gaps[9, 1] = targets[9, 1] = np.nan
        draws = 23
        actual = study.intervals(f, train, test, targets, gaps, draws=draws, batch=4)
        other = study.intervals(f, train, test, targets, gaps, draws=draws, batch=11)
        np.testing.assert_allclose(actual, other, rtol=0, atol=1e-12)
        rng = np.random.Generator(np.random.PCG64(4856004))
        reference = np.empty((draws, 2, 3))
        for k in range(draws):
            d = rng.integers(28, size=28, dtype=np.int64)
            e = rng.integers(24, size=24, dtype=np.int64)
            for y in range(2):
                valid = np.isfinite(targets[:, y])
                rates = study.augmented(train[d], test, y)
                row = study.explicit(test[valid, 3+2*y], rates[valid], targets[valid, y], gaps[valid, y],
                                     study.MAXIMA[y], np.bincount(e, minlength=24)[valid])
                reference[k, y] = row[3:]
        expected = np.transpose(np.percentile(reference, [2.5, 97.5], axis=0), (1, 2, 0))
        np.testing.assert_allclose(actual, expected, rtol=0, atol=1e-12)

    def test_frozen_public_code_and_aggregate_replay_checks_stop_before_input_on_drift(self):
        lock, _ = study.method_lock()
        common, original, first, second = study.engine(lock)
        self.assertEqual(original.HORIZON, 4.5)
        self.assertEqual(first["outcomes"]["C"]["observed"], 74)
        self.assertEqual(second["outcomes"]["H"]["observed"], 69)
        with patch.object(common, "run", return_value=second):
            study.replay(common, None)
            with self.assertRaisesRegex(study.Blocked, "codeLock"):
                study.run(None, "0"*64)
            with patch.object(common, "run", return_value={"schema": "other"}):
                with self.assertRaisesRegex(study.Blocked, "priorReplay"):
                    study.replay(common, None)

    def test_only_aggregate_statistics_appear_and_nominal_difference_must_match(self):
        lock, _ = study.method_lock()
        _, _, first, second = study.engine(lock)
        point = np.zeros((2, 6))
        for y, name in enumerate(("C", "H")):
            nominal = second["outcomes"][name]["publishedDifference"]
            point[y] = [nominal, nominal+.02, nominal+.03, -.01, .03, .02]
        intervals = np.broadcast_to([-.33333333, .33333333], (2, 3, 2))
        data = study.public_results(point, intervals, first, second)
        self.assertEqual(data["C"]["orderedAssignments"], 5402)
        self.assertEqual(data["H"]["orderedAssignments"], 4692)
        self.assertEqual(data["H"]["contrasts"]["ownMinusMismatched"]["ci95"], [-.333333, .333333])
        self.assertNotRegex(json.dumps(data), r"participant_id|CogW|MRIW|rateVector|history|bootstrapSamples")
        with self.assertRaisesRegex(study.Blocked, "summary"):
            study.public_results(point, intervals[..., ::-1], first, second)
        point[0, 0] += .5
        with self.assertRaisesRegex(study.Blocked, "numericalAgreement"):
            study.public_results(point, intervals, first, second)


if __name__ == "__main__":
    unittest.main()
