"""Generated controls for the paired routing statistic. No files from the sleep release."""
import json
import math
from pathlib import Path
import random
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import sleep_routing_scores as study


A = ((0., 0.), (1., 1.))
B = A[::-1]


def generated():
    rng = random.Random(49831)
    # Exact dyadic inputs for an independent conventional floating-point calculation.
    def night():
        return tuple(tuple(rng.randrange(-11, 12)/64 for _ in range(2)) for _ in range(2))
    return [(night(), night()) for _ in range(22)]


def direct(groups, reference, margin, personal):
    """Reconstruct both presented costs without the interval-overlap identity."""
    yes, no, missing = [], [], []
    for i, pair in enumerate(groups):
        target = pair[1-reference]
        if personal:
            fixed = pair[reference]
        else:
            peers = groups[:i]+groups[i+1:]
            fixed = [[sorted(other[reference][j][d] for other in peers)[10] for d in range(2)]
                     for j in range(2)]
        def cost(order):
            return sum(abs(expected-observed) for a, b in zip(fixed, order)
                       for expected, observed in zip(a, b))
        original, exchanged = map(cost, (target, target[::-1]))
        yes.append(int(original+margin < exchanged))
        no.append(int(exchanged+margin < original))
        missing.append(int(abs(exchanged-original) <= margin))
    assert all(a+b+c == 1 for a, b, c in zip(yes, no, missing))
    return yes, dict(correct=sum(yes), falseAlarms=sum(no), missedSwaps=sum(no),
                     abstainUnchanged=sum(missing), abstainSwapped=sum(missing))


def reference_interval(first, second):
    rng = random.Random(714522)
    contrasts = []
    for _ in range(10000):
        people = [rng.randrange(22) for _ in range(22)]
        a = sum(first[i] for i in people)
        b = sum(second[i] for i in people)
        contrasts.append(round(100*(a-b)/22, 9))
    contrasts.sort()
    return [contrasts[249], contrasts[9749]]


class ScoreTests(unittest.TestCase):
    def test_six_conditions_fixed_order_independent_median_and_bootstrap(self):
        groups = generated()
        state = random.getstate()
        actual = study.score(groups)
        self.assertEqual(state, random.getstate())
        self.assertEqual(json.loads(json.dumps(actual, allow_nan=False)), actual)
        self.assertEqual(len(actual), 6)
        for pos, result in enumerate(actual):
            ref, index = divmod(pos, 3)
            margin = (.05, 0., .2)[index]
            a, personal = direct(groups, ref, margin, True)
            b, pooled = direct(groups, ref, margin, False)
            both = sum(x*y for x, y in zip(a, b))
            paired = dict(bothCorrect=both, personalOnly=sum(a)-both, pooledOnly=sum(b)-both,
                          neitherCorrect=22-sum(a)-sum(b)+both)
            self.assertEqual(sum(paired.values()), 22)
            self.assertEqual(result, dict(direction=("1to2", "2to1")[ref], margin=margin, personal=personal,
                                          pooled=pooled, paired=paired,
                                          differencePoints=round(100*(sum(a)-sum(b))/22, 9),
                                          intervalPoints=None if pos else reference_interval(a, b)))
        self.assertEqual(groups, generated())

    def test_leave_one_out_reverses_a_balanced_group_and_changes_with_direction(self):
        # An 11:11 split makes the other 21 select the opposite reference for everyone.
        groups = [(A, A)]*8+[(A, B)]*3+[(B, A)]*4+[(B, B)]*7
        actual = study.score(groups)
        original, reverse = actual[0], actual[3]
        self.assertEqual(original["personal"]["correct"], 15)
        self.assertEqual(original["pooled"]["correct"], 7)
        self.assertEqual(original["paired"], dict(bothCorrect=0, personalOnly=15, pooledOnly=7, neitherCorrect=0))
        self.assertEqual(original["differencePoints"], 36.363636364)
        self.assertEqual(reverse["personal"]["correct"], 15)
        self.assertEqual(reverse["pooled"]["correct"], 11)
        self.assertEqual(reverse["differencePoints"], 18.181818182)
        self.assertEqual(reverse["paired"], dict(bothCorrect=8, personalOnly=7, pooledOnly=3, neitherCorrect=4))
        self.assertEqual(original["intervalPoints"], reference_interval(
            [1]*8+[0]*7+[1]*7, [0]*8+[1]*7+[0]*7))

    def test_unchanged_wrong_abstaining_and_complete_person_blocks(self):
        tied = ((0., 1.), (0., 1.))
        groups = [(A, A)]*7+[(A, B)]*5+[(A, tied)]*10
        result = study.score(groups)[0]
        counts = dict(correct=7, falseAlarms=5, missedSwaps=5, abstainUnchanged=10, abstainSwapped=10)
        self.assertEqual(result["personal"], counts)
        self.assertEqual(result["pooled"], counts)
        self.assertEqual(result["paired"], dict(bothCorrect=7, personalOnly=0, pooledOnly=0, neitherCorrect=15))
        self.assertEqual(result["intervalPoints"], [0., 0.])
        only_ties = study.score([(tied, tied)]*22)
        for record in only_ties:
            self.assertEqual(record["paired"]["neitherCorrect"], 22)
            self.assertEqual(record["personal"]["abstainSwapped"], 22)
            self.assertEqual(record["personal"]["falseAlarms"], 0)

    def test_strict_margins_adjacent_floats_and_large_common_costs(self):
        # Large identical vertical offsets add to BOTH costs and mask the gap in a naive subtraction.
        for margin in (.05, .2):
            middle = margin/2
            low, high = math.nextafter(middle, 0.), math.nextafter(middle, math.inf)
            for length, correct in ((low, 0), (middle, 0), (high, 1)):
                pair = (((0., 0.), (length, 0.)), ((0., 1e30), (length, 1e30)))
                ref, target = study._inputs([pair]*22)[0]
                normal = study._challenge(ref, target)
                reverse = study._challenge(ref, target[::-1])
                self.assertEqual(normal, reverse[::-1])
                self.assertEqual(normal[0], 2*length)
                first, scores = study._counts([normal]*22, margin)
                second, swapped = study._counts([reverse]*22, margin)
                self.assertEqual(scores, (correct,)*22)
                self.assertEqual(swapped, (0,)*22)
                self.assertEqual(first["abstainUnchanged"], 22*(1-correct))
                self.assertEqual(second["missedSwaps"], 22*correct)
                self.assertEqual(study._counts([normal]*22, 0.)[0]["correct"], 22)
        # Equal-size, opposing overlaps in two coordinates cancel even at zero threshold.
        self.assertEqual(study._challenge(A, ((0., 1.), (1., 0.))), (0, 0))

    def test_exact_order_statistics_and_draw_count(self):
        class Draws:
            calls = 0
            def randrange(self, n):
                if n != 22:
                    raise AssertionError("Wrong bootstrap population")
                draw = self.calls // 22
                self.calls += 1
                # Precisely 250 all-minus draws, 9500 neutral draws and 250 all-plus.
                return 8 if draw < 250 else (11 if draw < 9750 else 14)
        rng = Draws()
        values = [0]*22
        values[8], values[14] = -1, 1
        with patch.object(study.random, "Random", return_value=rng) as construct:
            self.assertEqual(study._interval(values), [-100., 0.])
            construct.assert_called_once_with(714522)
            self.assertEqual(rng.calls, 220000)

    def test_reject_incomplete_inputs_nonfinite_values_and_asymmetric_pairing(self):
        for wrong in (None, 0, "private", [], [A], [A]*3, [None, A], [[0., 1.], A]):
            with self.assertRaises(ValueError):
                study.score([(A, A)]*21+[wrong])
        for wrong in ([], [(A, A)]*21, [(A, A)]*23):
            with self.assertRaises(ValueError):
                study.score(wrong)
        for value in (float("nan"), math.inf, -math.inf, "1", None, True, object(), complex(1, 0)):
            with self.assertRaises(ValueError):
                study.score([(((value, 1.), (1., 0.)), A)]*22)
        for bad in ([(1, -1)]*21, [(1, -1)]*21+[(1, 0)], [(1, 1)]*22):
            with self.assertRaises(ValueError):
                study._counts(bad, 0.)
        for bad in ([1]*21, [0]*21+[2], [True]*22):
            with self.assertRaises(ValueError):
                study._interval(bad)
        bogus = (dict(correct=21), (1,)*22)
        with patch.object(study, "_counts", return_value=bogus), self.assertRaisesRegex(ValueError, "denominator"):
            study._compare("1to2", .05, [], [])
        with patch.object(study, "_gap", return_value=1), self.assertRaisesRegex(ValueError, "symmetry"):
            study._challenge(A, B)


if __name__ == "__main__":
    unittest.main()
