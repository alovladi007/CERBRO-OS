"""Generated interval, alignment, bootstrap and suppression controls. Never loads source observations."""
from itertools import permutations
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import neonatal_intervals as study


def array(*strings):
    return np.array([[int(x) if x != "?" else -1 for x in row] for row in strings], dtype=np.int8)


def row(*strings):
    result = study.recording(array(*strings))
    study.validate(result)
    return result


class IntervalTests(unittest.TestCase):
    def test_worker_controls_and_half_open_runs(self):
        self.assertEqual(study.generated_controls(), 9)
        self.assertEqual(study.runs(array("1011101")[0]), ((0, 1), (2, 5), (6, 7)))
        self.assertEqual(study.runs(array("000")[0]), ())
        self.assertEqual(study.runs(array("1")[0]), ((0, 1),))
        edge = row("1100", "0011", "1111")
        chain = row("11000", "01110", "00011")
        for case in (edge, chain):
            self.assertEqual(case["noIntersection"], 3)
            self.assertEqual(case["anyCandidates"], 0)
            self.assertEqual(case["fragmented"], 0)

    def test_inclusive_thresholds_and_primary_unmatched_categories(self):
        third = row("111", "010", "010")
        half = row("11", "10", "10")
        below = row("1111", "0100", "0100")
        self.assertEqual((third["thirdTrios"], third["halfTrios"]), (1, 0))
        self.assertEqual(half["halfTrios"], 1)
        self.assertEqual((below["anyTrios"], below["thirdTrios"], below["belowThreshold"]), (1, 0, 3))
        # A long mark touches two shorter marks. Its eligible match takes precedence.
        mixed = row("1111111101", "1000111100", "1000111100")
        self.assertEqual([mixed[k] for k in study.UNMATCHED], [1, 2, 0])
        self.assertEqual(mixed["common"], 4)
        self.assertEqual(mixed["unanimous"], 5)
        self.assertEqual(mixed["fragmented"], 1)
        two = row("111111", "101010", "000000")
        self.assertEqual(two["fragmented"], 1)
        self.assertEqual(two["noIntersection"], 4)

    def test_one_to_one_tie_shared_time_and_count_priority(self):
        tie = row("111111111", "111101111", "111101111")
        self.assertEqual([tie[k] for k in ("thirdCandidates", "thirdTrios", "halfTrios", "competition",
                                           "intervals", "fragmented", "common")], [2, 1, 0, 2, 5, 1, 4])
        snap = study.summarize([tie]*5)
        self.assertEqual(snap["rules"]["third"]["recordingMean"]["value"], .6)
        self.assertEqual(snap["rules"]["third"]["fractionOfUnanimousTime"], .5)
        self.assertEqual(snap["rules"]["third"]["unmatchedBreakdown"]["competition"], 10)
        # A long middle match would prevent either end. Maximize count first.
        cases = [study.Candidate((0, 0, 0), 0, 1, 14),
                 study.Candidate((1, 0, 1), 2, 12, 16),
                 study.Candidate((1, 1, 2), 15, 1, 14)]
        self.assertEqual(study.assign(cases), [cases[0], cases[2]])
        self.assertEqual(study.assign(cases[:2]), [cases[1]])
        with self.assertRaises(ValueError):
            study.assign(cases[::-1])

    def test_intersecting_unions_do_not_forbid_two_trios(self):
        track = array("111110111", "111011111", "111000111")
        trios = study.sweep([study.runs(r) for r in track])
        self.assertEqual(len(trios), 2)
        self.assertEqual(study.assign(trios), trios)
        self.assertEqual(study.recording(track)["halfTrios"], 2)

    def test_generated_grid_sweep_and_exhaustive_selection(self):
        rng = np.random.default_rng(291)
        for _ in range(180):
            duration = rng.integers(1, 20)
            bits = (rng.random((3, duration)) < rng.uniform(.25, .9)).astype(np.int8)
            spans = [study.runs(r) for r in bits]
            candidates = study.sweep(spans)
            self.assertEqual(candidates, study.grid_trios(bits, spans))
            for rule in study.RULES:
                pool = [c for c in candidates if study.eligible(c, rule)]
                self.assertEqual(study.assign(pool), study.exhaustive(spans, rule))
            study.validate(study.recording(bits))

    def test_split_at_any_missing_cell_before_reversal(self):
        split = row("101?111", "1101111", "1011111")
        first = row("101", "110", "101")
        second = row("111", "111", "111")
        self.assertEqual(split, first+second)
        # Reversing a complete recording would move the lone mark across the gap.
        preserved = row("1?000", "11000", "11000")
        self.assertEqual([preserved[k] for k in study.REVERSED], [1, 1, 1])
        self.assertEqual((preserved["intervals"], preserved["positiveRatings"]), (3, 3))

    def test_invalid_ratings_and_corrupted_internal_counts(self):
        for a in [array("??", "00", "11"), array("2", "1", "1"), array("1", "1"),
                  np.zeros((3, 0), dtype=np.int8), np.ones((3, 3), dtype=float)]:
            with self.assertRaises(ValueError):
                study.recording(a)
        for key, value in [("fragmented", 4), ("common", 0), ("reverse0", 2), ("thirdTrios", 0),
                           ("anyCandidates", 0), ("competition", 1), ("halfTrios", -1), ("intervals", True)]:
            corrupted = row("1", "1", "1")
            corrupted[key] = value
            with self.assertRaises(ValueError):
                study.summarize([corrupted])
        invalid = row("1", "1", "1")
        del invalid["reverse2"]
        with self.assertRaises(ValueError):
            study.validate(invalid)

    def test_observer_relabeling_and_reversal(self):
        original = array("001", "100", "100")
        result = study.recording(original)
        self.assertEqual([result[k] for k in study.REVERSED], [1, 0, 0])
        self.assertEqual(result["thirdTrios"], 0)
        for order in permutations(range(3)):
            relabeled = study.recording(original[list(order)])
            self.assertEqual([relabeled[k] for k in study.REVERSED], [result["reverse"+str(i)] for i in order])
            for k in result.keys()-set(study.REVERSED):
                self.assertEqual(relabeled[k], result[k])
        control = study.summarize([result]*5)["control"]
        self.assertAlmostEqual(control["recordingMean"]["value"], 1/3)
        self.assertAlmostEqual(control["differencePoints"]["value"], -100/3)

    def test_undefined_zero_and_unequal_number_of_marks(self):
        empty = row("00", "00", "00")
        blank = study.summarize([empty]*6)
        self.assertIsNone(blank["rules"]["third"]["pooledFraction"])
        self.assertIsNone(blank["rules"]["third"]["recordingMean"]["value"])
        self.assertEqual(blank["rules"]["third"]["recordingMean"]["undefined"], 6)
        self.assertIsNone(blank["rules"]["third"]["fractionOfUnanimousTime"])
        solo = row("1", "0", "0")
        joint = row("101", "101", "101")
        report = study.summarize([solo, joint, empty])
        rule = report["rules"]["third"]
        self.assertEqual(rule["pooledFraction"], 6/7)
        self.assertEqual(rule["recordingMean"], dict(defined=2, undefined=1, value=.5, bootstrap95=[0., 1.]))
        self.assertEqual(report["control"]["differencePoints"]["value"], 0)
        self.assertEqual(report["coverage"]["emptyRecordings"], 1)
        self.assertEqual(report["coverage"]["activeRecordings"], 2)

    def test_recording_support_suppresses_full_partition_independently_of_fragmentation(self):
        many = row("111111111111111", "101010101010101", "000000000000000")
        solo = row("1", "0", "0")
        tie = row("111111111", "111101111", "111101111")
        below = row("1111", "1000", "1000")
        hidden = study.summarize([many]*4)
        self.assertIsNone(hidden["fragmentedIntervals"])
        self.assertIsNone(hidden["rules"]["third"]["unmatchedBreakdown"])
        partial = study.summarize([many]*4+[solo])
        self.assertIsNone(partial["fragmentedIntervals"])
        self.assertEqual(partial["rules"]["third"]["unmatchedBreakdown"]["noIntersection"], 37)
        masked = study.summarize([many]*5+[tie]*5+[below]*4)
        self.assertEqual(masked["fragmentedIntervals"], 10)
        self.assertIsNone(masked["rules"]["third"]["unmatchedBreakdown"])
        shown = study.summarize([many]*5+[tie]*5+[below]*5)
        self.assertEqual(shown["rules"]["third"]["unmatchedBreakdown"],
                         dict(noIntersection=45, competition=10, belowThreshold=15))

    def test_exact_recording_draws_and_paired_difference(self):
        empty = row("0", "0", "0")
        original = row("100", "100", "100")
        control = row("100", "001", "001")
        both = row("1", "1", "1")
        rows = [empty]*11 + [original, control, both]*19 + [empty]*11
        report = study.summarize(rows)
        draws = np.random.default_rng(79037).integers(0, 57, size=(10000, 57))
        values = np.array([1., -1/3, 0.]*19)
        expected = 100*np.percentile(values[draws].mean(axis=1), [2.5, 97.5], method="linear")
        contrast = report["control"]["differencePoints"]
        self.assertEqual((contrast["defined"], contrast["undefined"]), (57, 22))
        self.assertAlmostEqual(contrast["value"], 100*values.mean())
        np.testing.assert_allclose(contrast["bootstrap95"], expected, rtol=0, atol=1e-13)
        self.assertAlmostEqual(report["control"]["recordingMean"]["value"], 4/9)
        for rule in study.RULES:
            self.assertAlmostEqual(report["rules"][rule]["recordingMean"]["value"], 2/3)
        self.assertEqual(report, study.summarize(rows))


if __name__ == "__main__":
    unittest.main()
