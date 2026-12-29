"""Exact small-track oracle for the fixed review budgets. Generated marks only."""
from fractions import Fraction
from itertools import product
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import neonatal_review as nr


def exact_pair(first, second, third):
    """Enumerate all gaps and average the possible rank slots of each tied second."""
    eligible = [i for i, (a, b) in enumerate(zip(first, second, strict=True)) if a == b]
    split = [i for i in range(len(first)) if first[i] != second[i]]
    gap = {i: min((abs(i-j) for j in split), default=0) for i in eligible}
    groups = [[i for i in eligible if first[i] == label] for label in (0, 1)]
    result = {}
    for pct in (5, 10, 20):
        budget = Fraction(len(eligible)*pct, 100)
        whole = int(budget)
        # A fixed integer number of seats and at most one randomized last seat.
        seats = [Fraction(rank < whole) for rank in range(len(eligible))]
        if whole < len(seats):
            seats[whole] = budget-whole
        nearby, matched, reverse = {}, {}, {}
        for i in eligible:
            ahead = sum(d < gap[i] for d in gap.values())
            tied = sum(d == gap[i] for d in gap.values())
            nearby[i] = sum(seats[ahead:ahead+tied])/tied
        for group in groups:
            for rank, i in enumerate(group):
                matched[i] = sum(nearby[j] for j in group)/len(group)
                reverse[i] = nearby[group[-rank-1]]
        # Only now inspect the withheld track.
        dissent = [i for i in eligible if first[i] != third[i]]
        result[pct] = dict(eligible=len(eligible), dissent=len(dissent), reviewed=budget,
                           uniform=Fraction(len(dissent)*pct, 100),
                           proximity=sum(nearby[i] for i in dissent),
                           matched=sum(matched[i] for i in dissent),
                           reverse=sum(reverse[i] for i in dissent))
    return result


def toggle(track, indices):
    return tuple(bit ^ (i in indices) for i, bit in enumerate(track))


class ReviewOracle(unittest.TestCase):
    def compare(self, first, second, third):
        expected = exact_pair(first, second, third)
        # The production interface needs its native int8 arrays. All expected
        # values above come from plain Python integers, lists and rationals.
        actual = nr.pair(*(nr.np.array(track, dtype=nr.np.int8) for track in (first, second, third)))
        self.assertEqual(set(actual), {5, 10, 20})
        for pct, row in expected.items():
            for field in ("eligible", "dissent"):
                self.assertEqual(actual[pct][field], row[field], (pct, field))
            for field in ("reviewed", "proximity", "uniform", "matched", "reverse"):
                self.assertAlmostEqual(actual[pct][field], float(row[field]), delta=1e-12, msg=(pct, field))
        return expected

    def test_all_584_ordered_short_triples(self):
        checked = 0
        for n in range(1, 4):
            for tracks in product(product((0, 1), repeat=n), repeat=3):
                with self.subTest(tracks=tracks):
                    self.compare(*tracks)
                checked += 1
        self.assertEqual(checked, 584)

    def test_one_mismatch_distinguishes_all_four_yields(self):
        # The first second is split. At 10% the pair reviews ranks 1, 2 and
        # one tenth of 3. Ranks 1 and 3 are two of six agreed positives.
        first = tuple(int(i in {1, 3, 8, 11, 12, 18}) for i in range(22))
        second = toggle(first, {0})
        third = toggle(first, {1})
        exact = self.compare(first, second, third)
        self.assertEqual(exact[10], dict(eligible=21, dissent=1, reviewed=Fraction(21, 10),
                                         proximity=1, uniform=Fraction(1, 10),
                                         matched=Fraction(11, 60), reverse=0))
        self.assertEqual(self.compare(second, first, third), exact)
        self.assertEqual(self.compare(first[::-1], second[::-1], third[::-1]), exact)

    def test_each_inclusion_weight_with_tied_edges_and_adjacent_splits(self):
        for n, splits in ((34, {1, 2, 31}), (26, {10}), (21, set())):
            first = tuple(int(i % 7 in {0, 2, 3}) for i in range(n))
            second = toggle(first, splits)
            # A single withheld flip isolates that second's inclusion
            # probability, including zero for every ineligible second.
            for i in range(n):
                with self.subTest(n=n, flip=i):
                    self.compare(first, second, toggle(first, {i}))
            opposite = toggle(first, range(n))
            for row in self.compare(first, second, opposite).values():
                for field in ("proximity", "uniform", "matched", "reverse"):
                    self.assertEqual(row[field], row["reviewed"])
            third = toggle(first, {0, 4, 8, 9, 17, n-1})
            normal = self.compare(first, second, third)
            self.assertEqual(self.compare(first[::-1], second[::-1], third[::-1]), normal)
