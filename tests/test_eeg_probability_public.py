"""Synthetic disclosure controls for a minimum-contributor reliability export."""
from copy import deepcopy
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import sys
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_probability_public as pub
import eeg_probability_scores as scoring
import eeg_restart_rehearsal as prior


def generated():
    p = np.array([0., .1, .1, .15, .19, .499, .5, .51, .55, .59, .9, 1.])
    y = np.tile([0,1], 6)
    owner = np.concatenate((np.arange(6), (np.arange(6)+1)%6))
    raw = scoring.summarize({k:p for k in ("pre","post","band")}, y, owner)
    return raw, p, y, owner


class Disclosure(unittest.TestCase):
    def test_no_merge_uses_original_bytes(self):
        self.assertRegex(pub.lock(), "^[a-f0-9]{64}$")
        p = np.tile(np.arange(10)/10, 5)
        y, owner = np.tile([0,1],25), np.repeat(np.arange(5),10)
        bins = scoring.summarize({k:p for k in ("pre","post","band")}, y, owner)["models"]["band"]["bins"]
        result = pub.publish(bins, p, y, owner)
        self.assertEqual(result, [dict(start=i, end=i+1, contributors=5, **b) for i, b in enumerate(bins)])

    def test_right_then_left_pooling_without_crossing_threshold(self):
        raw, p, y, owner = generated()
        bins = raw["models"]["pre"]["bins"]
        original = deepcopy(bins)
        table = pub.publish(bins,p,y,owner)
        self.assertEqual(original, bins)
        self.assertEqual([b["trials"] for b in table], [6,0,0,0,0,6,0,0,0,0])
        for start in (0, 5):
            block = table[start:start+5]
            self.assertTrue(all((v["start"],v["end"]) == (start,start+5) for v in block))
            self.assertEqual(block[0]["contributors"], 6)
            self.assertAlmostEqual(block[0]["meanProbability"], p[p<.5 if start==0 else p>=.5].mean())
            self.assertTrue(all(v["meanProbability"] is v["observedRate"] is None and
                                v["totalWeight"] == v["contributors"] == 0 for v in block[1:]))
        self.assertEqual(json.loads(pub.replay.raw(table)), table)

    def test_repeated_contributor_cannot_fill_a_sparse_side(self):
        with self.assertRaises(ValueError):
            pub.ranges([{1,2,3}]*4+[{4}]+[set(range(20))]*5)
        empty = pub.ranges([set()]*5+[set(range(20))]*5)
        self.assertEqual(len(empty),10)
        self.assertFalse(empty[4][2])

    def test_overlapping_people_counted_once(self):
        groups = [{0, 1, 2}, {1, 2, 3}, {3, 4}, set(), set()] + [set()]*5
        runs = pub.ranges(groups)
        self.assertEqual(runs[0], (0,3,set(range(5))))
        self.assertEqual(runs[1], (3,4,set()))

    def test_reports_with_changed_weights_and_values_rejected(self):
        raw, p, y, owner = generated()
        for k in ["trials","totalWeight","meanProbability","observedRate"]:
            cells = deepcopy(raw["models"]["pre"]["bins"])
            cells[0][k] += .01
            with self.assertRaises(ValueError):
                pub.publish(cells,p,y,owner)

    def test_complete_reexecution_precedes_reporting(self):
        raw, p, y, owners = generated()
        raw.update(methodSha256=pub.REPLAY,protocol=pub.replay.PROTOCOL)
        with TemporaryDirectory() as folder:
            first, second = [Path(folder).resolve()/key for key in ("a","b")]
            for path in first,second:
                prior.write_new(path,raw)
                path.chmod(0o600)
            args = SimpleNamespace(first_private=first, second_private=second,release_sha256=pub.lock())
            def make(_):
                return {**scoring.summarize({k:p for k in ("pre","post","band")},y,owners),
                        "methodSha256":pub.REPLAY,"protocol":pub.replay.PROTOCOL}
            with patch.object(pub.replay,"analyze",make):
                result = pub.analyze(args)
                self.assertEqual(result["release"]["minimumPeople"],5)
                self.assertEqual(result["models"]["band"]["brier"],raw["models"]["band"]["brier"])
                self.assertEqual(result["effects"],raw["effects"])
                self.assertEqual(first.read_bytes(),second.read_bytes())
            with patch.object(pub.replay,"analyze",return_value=raw):
                with self.assertRaises(ValueError):
                    pub.analyze(args)
            args.second_private = first
            with self.assertRaises(ValueError):
                pub.private_record(args,prior.read_report)


if __name__ == "__main__":
    unittest.main()
