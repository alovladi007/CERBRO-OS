"""Released cohort arithmetic, exact byte checks and exhaustive small binary tables."""
from copy import deepcopy
from itertools import product
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_cohort_audit as audit

JOIN = (ROOT/"docs/EEG-DEVELOPMENT-JOIN.json").read_bytes()
SOURCE = (ROOT/"docs/EEG-SOURCE-REPLAY.json").read_bytes()


class CohortAudit(unittest.TestCase):
    def test_released_evidence_and_missing_rebuilds(self):
        result = audit.published()
        self.assertEqual(audit.RECEIPT.read_bytes(), audit.refs.canonical(result))
        self.assertEqual(result["rebuildMissing"], ["graz", "cho"])
        self.assertTrue(result["reducedSourceFieldsAgree"])
        self.assertEqual(result["sourceRepeat"]["post"]["disagreements"], [0, 1194])
        self.assertEqual(result["sourceThreeRuns"]["post"]["disagreements"], [5, 1794])
        groups = result["historical"]["cohorts"]
        self.assertEqual({k: v["post"]["disagreements"][0] for k, v in groups.items()},
                         {"source": 5, "graz": 17, "cho": 58})
        self.assertEqual(groups["cho"]["post"]["left"]["correct"], [3415, 3445])
        self.assertEqual(groups["cho"]["post"]["right"]["correct"], [1331, 1303])

    def test_every_possible_small_paired_and_three_way_table(self):
        # Enumerate actual prediction patterns, independently of the formula.
        for k in (2, 3):
            for n in range(1, 5):
                extrema = {}
                for calls in product(product((0, 1), repeat=n), repeat=k):
                    hits = tuple(map(sum, calls))
                    count = sum(len(set(values)) > 1 for values in zip(*calls))
                    least, most = extrema.get(hits, [n, 0])
                    extrema[hits] = [min(least, count), max(most, count)]
                self.assertEqual(len(extrema), (n+1)**k)
                for hits, expected in extrema.items():
                    self.assertEqual(audit.discordance(n, hits), expected)

    def test_reject_bad_inputs(self):
        for n, hits in [(0, [0, 0]), (1, [True, 1]), (2, [1, -1]), (10, [1, 11]), (3, [1]), (1, [1.0, 0])]:
            with self.assertRaises(ValueError):
                audit.discordance(n, hits)
        old = audit.canonical(SOURCE)["study"]
        for corrupt in (lambda s: s.update(participants=44), lambda s: s.update(trials=1900),
                        lambda s: s["models"]["post"]["confusion"][0].__setitem__(1, 290),
                        lambda s: s["models"]["post"].update(confusion=[[971], [947]]),
                        lambda s: s["models"]["spatial"].update(above=0)):
            altered = deepcopy(old)
            corrupt(altered)
            with self.assertRaises(ValueError):
                audit.compare([old, altered], "post")

    def test_cross_reader_rejects_broken_pairs_and_byte_changes(self):
        for data in (SOURCE[:-1], SOURCE.replace(b'"fits": 100', b'"fits": 0, "fits": 100'),
                     SOURCE.replace(b'"fits": 100', b'"fits": 100.00000000000000001'),
                     SOURCE.replace(b'"corrected": 650', b'"corrected": 651')):
            with self.assertRaises(ValueError):
                audit.inspect(JOIN, {"source": data})
        for key in ("graz", "unknown"):
            with self.assertRaises(ValueError):
                audit.inspect(JOIN, {key: SOURCE})
        join = audit.canonical(JOIN)
        join["timingsByFold"][0]["epochsWithTiming"] -= 1
        with self.assertRaises(ValueError):
            audit.inspect(audit.refs.canonical(join), {})


if __name__ == "__main__":
    unittest.main()
