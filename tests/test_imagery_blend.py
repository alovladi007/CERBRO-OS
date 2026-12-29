"""Generated sign and score controls plus deterministic public-aggregate replay."""
from itertools import combinations_with_replacement, product
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import imagery_blend as audit


def from_scores(side, scores):
    """Personal and donor signed scores. The true class is 0 for left, 1 for right."""
    hits = [tuple((v >= 0) == side for v in ((p+d)/2, p, d)) for p, d in scores]
    totals = [sum(row[j] for row in hits) for j in range(3)]
    pairs = [(sum(row[x] and not row[y] for row in hits), sum(row[y] and not row[x] for row in hits))
             for x, y in ((0, 1), (0, 2), (1, 2))]
    return audit.side_cells(len(scores), totals, pairs)


def enumerate_extrema(n):
    orders = [row for row in product(range(3), repeat=3) if set(row) == set(range(max(row)+1))]
    bounds = {}
    for sample in combinations_with_replacement(orders, n):
        margins = tuple(tuple(sum((row[i] > row[j])-(row[i] < row[j]) == sign for row in sample)
                              for sign in (1, 0, -1)) for i, j in ((0, 1), (0, 2), (1, 2)))
        totals = dict(strictlyAboveBoth=sum(b > max(p, d) for b, p, d in sample),
                      strictlyBelowBoth=sum(b < min(p, d) for b, p, d in sample),
                      atLeastBoth=sum(b >= max(p, d) for b, p, d in sample))
        ranges = bounds.setdefault(margins, {key: [n, 0] for key in totals})
        for key, count in totals.items():
            ranges[key] = [min(ranges[key][0], count), max(ranges[key][1], count)]
    return bounds


class BlendTests(unittest.TestCase):
    def test_exact_zero_selects_right(self):
        # Mean equals zero in either orientation. Component zeros also select right.
        scores = [(3, -3), (-2, 2), (0, 0), (0, -1)]
        left = from_scores(0, scores)
        right = from_scores(1, scores)
        self.assertEqual(left, dict(followDonorRight=1, followDonorWrong=1,
                                    followPersonalRight=0, followPersonalWrong=1, bothRight=0, bothWrong=1))
        self.assertEqual(right, dict(followDonorRight=1, followDonorWrong=1,
                                     followPersonalRight=1, followPersonalWrong=0, bothRight=1, bothWrong=0))

    def test_decisions_and_unattainable_oracle(self):
        summary = audit.describe(from_scores(1, [(3, -1), (1, -4), (-1, 4), (-2, 1), (2, 3), (-1, -2), (-2, 5)]))
        self.assertEqual(summary["conflicts"], 5)
        self.assertEqual(summary["conflictHits"], dict(blend=3, donor=3, personal=2))
        self.assertEqual((summary["netVsPersonal"], summary["netVsDonor"]), (1, 0))
        self.assertEqual((summary["oracleCorrect"], summary["missedByBlend"]), (6, 2))

    def test_no_conflict(self):
        summary = audit.describe(from_scores(0, [(-1, -2), (1, 4), (0, 3)]))
        self.assertEqual(summary["conflicts"], 0)
        self.assertEqual(summary["oracleCorrect"], 1)
        self.assertTrue(all(x is None for x in summary["conflictAccuracy"].values()))

    def test_illegal_joint_changes(self):
        # Pair counts consistent with a blend overturning an agreement.
        with self.assertRaisesRegex(ValueError, "conflict"):
            audit.side_cells(2, [2, 1, 1], [(1, 0), (1, 0), (0, 0)])
        with self.assertRaisesRegex(ValueError, "confusion"):
            audit.side_cells(2, [2, 1, 1], [(0, 0), (0, 0), (0, 0)])
        for count in (True, 1.0, -1):
            with self.assertRaises(ValueError):
                audit.side_cells(2, [count]*3, [(0, 0)]*3)

    def test_fair_sequences_ties_and_direction(self):
        self.assertIsNone(audit.signs((0, 40, 0))["fairSignReference"])
        self.assertIsNone(audit.signs((0, 40, 0))["winsAmongNonTies"])
        row = audit.signs((3, 2, 1))
        self.assertEqual((row["winsAmongAll"], row["winsAmongNonTies"]), (0.5, 0.75))
        self.assertEqual(row["fairSignReference"], dict(atLeastObserved=5, sequences=16, fraction=5/16))
        self.assertEqual(audit.signs((0, 0, 5))["fairSignReference"]["fraction"], 1)
        self.assertEqual(audit.signs((5, 0, 0))["fairSignReference"]["fraction"], 1/32)

    def test_all_two_person_sign_margins(self):
        expected = enumerate_extrema(2)
        rows = [r for r in product(range(3), repeat=3) if sum(r) == 2]
        for margins in product(rows, repeat=3):
            if margins in expected:
                self.assertEqual(audit.rank_bounds(margins), expected[margins])
            else:
                with self.assertRaisesRegex(ValueError, "transitive"):
                    audit.rank_bounds(margins)

    def test_all_four_person_rankings(self):
        for margins, expected in enumerate_extrema(4).items():
            self.assertEqual(audit.rank_bounds(margins), expected)

    def test_extreme_signs_and_cycles(self):
        self.assertEqual(audit.rank_bounds([(0, 40, 0)]*3), dict(
            strictlyAboveBoth=[0, 0], strictlyBelowBoth=[0, 0], atLeastBoth=[40, 40]))
        self.assertEqual(audit.rank_bounds([(40, 0, 0)]*3)["strictlyAboveBoth"], [40, 40])
        with self.assertRaisesRegex(ValueError, "transitive"):
            audit.rank_bounds([(40, 0, 0), (0, 0, 40), (40, 0, 0)])

    def test_drift_and_repeat_refusal(self):
        raw = (ROOT / audit.SOURCE).read_bytes()
        with self.assertRaisesRegex(ValueError, "Changed"):
            audit.parse_public(raw+b" ")
        source = audit.parse_public(raw)
        source["contrasts"]["post"]["blend-donor"]["repeats"] = 32
        with self.assertRaisesRegex(ValueError, "Repeated"):
            audit.setting(source, "post", "")

    def test_report_matches_release(self):
        report = audit.report()
        serialized = json.dumps(report, indent=2, sort_keys=True, allow_nan=False)+"\n"
        self.assertEqual(serialized.encode(), (ROOT / "docs/IMAGERY-BLEND-RESULTS.json").read_bytes())
        for condition in ("postOne", "postTwo", "preOne", "anteriorOne"):
            tables = report[condition]["cueTables"]
            self.assertEqual(tables["pooled"]["cues"], 600)
            for key in audit.CELLS:
                self.assertEqual(tables["pooled"]["cells"][key],
                                 tables["left"]["cells"][key]+tables["right"]["cells"][key])


if __name__ == "__main__":
    unittest.main()
