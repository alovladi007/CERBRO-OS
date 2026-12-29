"""Check the exact aggregate report formats with standard Python and Node."""
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_reference_replay as r


class HistoricalReferences(unittest.TestCase):
    def test_four_publications(self):
        actual = r.replay()
        self.assertEqual(actual["reproducedFiles"], 4)
        self.assertFalse(actual["predictionDifferenceExplained"])
        self.assertEqual(actual["referenceFiles"]["transfer"]["comparedFields"], 15)
        self.assertEqual(actual["referenceFiles"]["cho"]["comparedFields"], 17)
        self.assertEqual(r.canonical(actual), (ROOT/"docs/EEG-REFERENCE-REPLAY.json").read_bytes())

    def test_nested_types_and_counts(self):
        self.assertTrue(r.equivalent({"x":[1,32.0,1e-5]}, {"x":[1.0,32,.00001]}))
        for b in ({"x":[True]}, {"x":["1"]}, {"x":[1,1]}, {"x":[1.01]}, {"x":[1],"n":1}):
            self.assertFalse(r.equivalent({"x":[1]}, b))

    def test_attribution_or_field_drift(self):
        src = r.module("eeg-transfer-evidence")
        a = r.main_files()["transfer"]
        for k in r.EXTRAS:
            with self.assertRaises(ValueError):
                r.reconcile(a, r.canonical(dict(src, **{k:None})), "transfer")
        src["sourceTest"]["participants"] -= 1
        with self.assertRaises(ValueError):
            r.reconcile(a, r.canonical(src), "transfer")


if __name__ == "__main__":
    unittest.main()
