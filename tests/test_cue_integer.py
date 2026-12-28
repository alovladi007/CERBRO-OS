"""Exercise the joint error integer check in the existing research CI suite."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from verify_cue_overlap import verify


class CueIntegerReplay(unittest.TestCase):
    def test_aggregate_constraints(self):
        result = verify()
        self.assertEqual(result["exactHandRanges"], 40)
        self.assertEqual(result["measured"], 9)
        self.assertEqual(result["tightened"], 7)
        self.assertEqual(result["unchanged"], 4)
