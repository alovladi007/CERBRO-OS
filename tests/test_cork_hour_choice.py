"""Generated controls and public commitments only. No private cache discovery or remote access."""
from collections import Counter
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
from itertools import product
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import cork_hour_choice as study

np, prior = study.np, study.prior


def generated_rows():
    """Artificial values with the published support. The two grade groups have unequal numbers of hours."""
    rows = []
    for key in range(53):
        if key < 16:
            grades = [1]*(2+(key < 5)) + [2 + key % 2]*(1+(key < 12))
        elif key <= 40:
            grades = [1]*(2+(key < 33)) + [4, 4]*(key < 20)
        elif key < 52:
            grades = [3]*(2+(key < 44))
        else:
            grades = [4]*4
        for i, grade in enumerate(grades, 1):
            bad = {(0, 1): 8, (0, 4): 1, (16, 1): 10, (17, 1): 10, (18, 1): 9,
                   (41, 1): 9, (16, 4): 9, (52, 1): 9}.get((key, i), 0)
            rejected = 18*bad + 6*((key, i) == (0, 1))
            rows.append(dict(person=key, epoch=i, grade=grade, hz=200 if key < 25 else 256,
                             sha256=sha256(f"generated-{key}-{i}".encode()).hexdigest(), explicitTiming=False,
                             rail=rejected, rejected=rejected, invalidMinutes=bad, flatLead=0, flatInput=0,
                             ties=0, minutes=60-bad, adjacent=180+key+7*i+90*(grade != 1),
                             shuffled=110+i, rmsMedian=1.5))
    return rows


def generated_reference(rows):
    deltas = []
    for key in range(16):
        groups = [[row["adjacent"]/row["minutes"] for row in rows
                   if row["person"] == key and row["grade"] in side] for side in ((1,), (2, 3))]
        deltas.append(sum(groups[1])/len(groups[1]) - sum(groups[0])/len(groups[0]))
    return dict(coverage=dict(all=study.COVERAGE),
                sensitivity=dict(paired=dict(status="reported", support=deepcopy(study.PAIRED),
                                             measures=dict(observed=dict(difference=dict(value=sum(deltas)/16))))))


class ChoiceTests(unittest.TestCase):
    def test_order_invariance_duplicate_mass_and_exact_zero(self):
        for groups in [((-1, 0, 0), (1, 0), (0, 2)), ((-2, -1), (-1, 1)), ((0,),),
                       ((660, -660, 660), (660, -660), (0, 0, 0, 1, -1, 2))]:
            exact = sorted(map(sum, product(*groups)))
            counts = study.distribution(groups)
            self.assertEqual(counts, Counter(exact))
            self.assertEqual(counts, study.distribution([g[::-1] for g in reversed(groups)]))
            self.assertEqual(study.choice_quantiles(counts),
                             [exact[(p*len(exact)-1)//40] for p in (1, 39)])
        self.assertEqual(study.choice_quantiles({-5: 1, 0: 38, 7: 1}), [-5, 0])
        self.assertEqual(study.choice_quantiles({0: 1}), [0, 0])
        self.assertEqual(study.distribution([(0,)*6]*16), {0: 6**16})
        self.assertEqual(study.distribution([(-660, 660)]*16)[0], 12870)
        for bad in ([], [(True,)], [[2.0]], [[661]], [(-661,)], [()], [[0]*7], [[0]]*17):
            with self.assertRaises(ValueError):
                study.distribution(bad)
        with self.assertRaisesRegex(ValueError, "multiplicities"):
            study.verify_dense([(0, 1, 1)], {0: 2, 1: 1})

    def test_rounded_nonpositive_probability_preserves_boundary_cases_and_half_up(self):
        for counts, expected in [({1: 2}, "0%"), ({-1: 2, 0: 3}, "100%"), ({0: 2, 1: 1}, "66.7%"),
                                 ({0: 1, 1: 15}, "6.3%"), ({0: 1, 1: 1999}, "0.1%"),
                                 ({0: 1, 1: 2000}, "<0.1%"), ({0: 1999, 1: 1}, ">99.9%")]:
            self.assertEqual(study.probability(counts), expected)

    def test_expectation_by_side_preserves_repeated_observations_and_equal_people(self):
        def side(*values):
            return [dict(adjacent=value) for value in values]
        pairs = [(side(100, 130), side(100, 100, 160)), (side(110), side(180))]
        groups, expected = study.choices(pairs, "adjacent")
        self.assertEqual(groups, [(0, 0, 60, -30, -30, 30), (70,)])
        self.assertEqual(expected, Fraction(5+70, 120))
        with self.assertRaisesRegex(ValueError, "expectation"):
            study.measurement(groups*8, expected+1, study.resamples())

    def test_whole_infant_draws_and_exact_linear_endpoints(self):
        groups = [(0, 0, 6), (0, 30)]*8
        draws = study.resamples()
        original = np.random.default_rng(53170).integers(0, 16, size=(10000, 16), dtype=np.int64)
        np.testing.assert_array_equal(original, draws[0])
        report = study.measurement(groups, Fraction(17, 120), draws)
        self.assertEqual(report["lower"], dict(value=0, bootstrap95=[0, 0]))
        self.assertEqual(report["upper"]["value"], 18/60)
        self.assertEqual(report["uniform"]["value"], 17/120)
        self.assertEqual(report["nonpositiveProbability"], "<0.1%")
        direct = np.where(original % 2 == 0, 2, 15).mean(axis=1)/60
        np.testing.assert_allclose(report["uniform"]["bootstrap95"],
                                   np.quantile(direct, [0.025, 0.975]), rtol=0, atol=1e-12)
        draws[1][0, 0] += 1
        with self.assertRaisesRegex(ValueError, "indexing"):
            study.estimate([1]*16, draws)
        with self.assertRaisesRegex(ValueError, "contributions"):
            study.estimate([Fraction(1, 7)]*16, draws)


class FrameTests(unittest.TestCase):
    def setUp(self):
        self.rows = generated_rows()
        self.receipt = generated_reference(self.rows)

    def test_exclusions_pair_support_and_same_keys_in_both_controls(self):
        sample = study.frame(self.rows, self.receipt)
        self.assertEqual(len(sample), 16)
        self.assertEqual(tuple(map(len, sample[0])), (2, 1))
        self.assertEqual([next(iter(a))["person"] for a, _ in sample], list(range(16)))
        for a, b in sample:
            self.assertEqual({r["grade"] for r in a}, {1})
            self.assertTrue({r["grade"] for r in b} <= {2, 3})
            self.assertTrue(all(r["minutes"] == 60 for r in a+b))
        value = study.summarize(self.rows, self.receipt)
        self.assertEqual(value, study.summarize(self.rows[::-1], self.receipt))
        self.assertTrue(value["allChoicesPositive"] and value["positiveWithResampling"])
        self.assertTrue(value["residualControlContrast"])
        self.assertEqual(value["observed"]["nonpositiveProbability"], "0%")
        self.assertEqual((value["pairedPeople"], value["selectedHours"], value["selectedMinutes"]),
                         (16, 32, 1920))
        # Moving an incomplete grade 2 hour onto the only hour of a paired infant loses that infant.
        x, y = (next(r for r in self.rows if r["person"] == key and r["grade"] == 2) for key in (0, 12))
        for name in ("minutes", "invalidMinutes", "rail", "rejected"):
            x[name], y[name] = y[name], x[name]
        with self.assertRaisesRegex(ValueError, "Complete support"):
            study.frame(self.rows, generated_reference(self.rows))

    def test_direction_is_separate_from_uncertainty_and_control(self):
        for row in self.rows:
            row["adjacent"] = 220 + ((-90 if row["person"] < 7 else 100) if row["grade"] > 1 else row["epoch"])
            row["shuffled"] = 120 + row["epoch"] * (-1)**row["person"]
        result = study.summarize(self.rows, generated_reference(self.rows))
        self.assertTrue(result["allChoicesPositive"])
        self.assertFalse(result["positiveWithResampling"])
        self.assertFalse(result["residualControlContrast"])
        for row in self.rows:
            row["adjacent"] = 220 if row["grade"] == 1 else 170 - row["epoch"]
        result = study.summarize(self.rows, generated_reference(self.rows))
        self.assertFalse(result["allChoicesPositive"])
        self.assertFalse(result["positiveWithResampling"])
        self.assertEqual(result["observed"]["nonpositiveProbability"], "100%")

    def test_insufficient_variation_in_either_measure_suppresses_both(self):
        for field in ("shuffled", "adjacent"):
            for n in (4, 5):
                data = [dict(r, **{field: 123}) if r["person"] >= n else r for r in self.rows]
                result = study.summarize(data, generated_reference(data))
                if n == 4:
                    self.assertEqual(result, dict(status="insufficientSupport", coverage=study.COVERAGE))
                else:
                    self.assertEqual(result["status"], "reported")

    def test_coverage_support_and_paired_replay_fail_closed(self):
        for change in ({"shuffled": 661}, {"minutes": 51}, {"rejected": 0}, {"grade": 4}, {"hz": 256},
                       {"epoch": 2}, {"sha256": self.rows[1]["sha256"]}, {"adjacent": 250}):
            damaged = [dict(self.rows[0], **change), *self.rows[1:]]
            with self.assertRaises(ValueError):
                study.frame(damaged, self.receipt)
        self.receipt["sensitivity"]["paired"]["support"]["grades23"]["minutes"] += 1
        with self.assertRaisesRegex(ValueError, "Paired support"):
            study.frame(self.rows, self.receipt)


class OperatorTests(unittest.TestCase):
    def test_pinned_public_reader_and_runtime(self):
        receipt, digest = study.references()
        self.assertEqual(receipt["protocol"], prior.source.PROTOCOL)
        self.assertEqual(receipt["files"][prior.source.ZIP], prior.ARCHIVE_SHA)
        self.assertEqual(digest, sha256((ROOT/"scripts/cork_hour_choice.py").read_bytes()).hexdigest())
        for key in study.PINS:
            with patch.dict(study.PINS, {key: "0"*64}), self.assertRaisesRegex(ValueError, "reference"):
                study.references()
        with patch.dict(os.environ, {"MKL_NUM_THREADS": "2"}), self.assertRaises(ValueError):
            study.runtime()
        with patch.object(np, "__version__", "0"), self.assertRaises(ValueError):
            study.runtime()
        with self.assertRaises(PermissionError):
            study.offline("socket.connect", None)
        with self.assertRaises(ValueError):
            study.encode(dict(value=float("nan")))

    def test_generated_full_replay_and_drift_checks(self):
        # Only the test fixture substitutes pins. The command offers no overrides.
        payload = study.encode(dict(protocol=prior.source.PROTOCOL, archive=prior.ARCHIVE_SHA,
                                    files=prior.source.TABLES, hours=generated_rows()))
        with TemporaryDirectory() as root, patch.object(prior, "PRIVATE_SHA", sha256(payload).hexdigest()):
            path = Path(root)/"hours.json"
            path.write_bytes(payload)
            path.chmod(0o600)
            expected = prior.run(path)
            ref = (expected, "b"*64)
            with patch.object(study, "runtime"), patch.object(study, "references", return_value=ref):
                report = study.run(path)
                raw = study.encode(report)
                self.assertLess(len(raw), 8192)
                self.assertEqual(report["status"], "reported")
                for blocked in ("person", "epoch", "grade", "sha256", "rmsMedian", "hz", "groups", "ways",
                                "counts", "histogram", "rejected", "rows", "keys"):
                    self.assertNotIn(f'"{blocked}":', raw.decode())
                self.assertNotIn(str(path), raw.decode())
                unrelated = deepcopy(expected)
                unrelated["grade4"]["status"] = "changed"
                with patch.object(prior, "run", return_value=unrelated), self.assertRaisesRegex(ValueError, "replay"):
                    study.run(path)
                with patch.object(prior, "run", return_value=expected):
                    with patch.object(study, "references", side_effect=[ref, (expected, "c"*64)]), \
                            self.assertRaisesRegex(ValueError, "drift"):
                        study.run(path)
                    with patch.object(prior, "read", side_effect=[generated_rows(), []]), \
                            self.assertRaisesRegex(ValueError, "drift"):
                        study.run(path)
                path.chmod(0o644)
                with self.assertRaisesRegex(ValueError, "Unsafe"):
                    study.run(path)
                path.chmod(0o600)
                path.write_bytes(payload+b" ")
                with self.assertRaisesRegex(ValueError, "commitment"):
                    study.run(path)


if __name__ == "__main__":
    unittest.main()
