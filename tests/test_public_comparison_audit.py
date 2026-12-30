"""Cross-language release replay and arithmetic controls without private inputs."""
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import public_comparison_audit as replay


class PublicArithmetic(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = replay.installed()
        cls.rows = {}
        for line in cls.raw.splitlines():
            item = json.loads(line, parse_float=Fraction)
            cls.rows[item["input"]["study"], item["input"]["variant"]] = item

    def test_complete_installed_release(self):
        result = replay.audit(self.raw)
        self.assertEqual(result["operations"], {"difference": 94, "reduction": 13, "ratio": 1})
        self.assertEqual(result["denominatorRows"], 45)
        self.assertEqual(result["reconstructedComparisons"], 108)
        self.assertEqual(result["groups"], 25)
        self.assertEqual(result["comparisons"], 108)

    def test_duplicate_or_missing_even_with_new_catalog_pin(self):
        lines = self.raw.splitlines(keepends=True)
        for altered in (self.raw[:-1], self.raw + lines[0]):
            with self.assertRaises(ValueError):
                replay.audit(altered)
        for altered in (b"".join(lines[:-1]), b"".join(lines[:-1]+[lines[0]])):
            with patch.object(replay, "CATALOG", sha256(altered).hexdigest()), self.assertRaises(ValueError):
                replay.audit(altered)

    def test_denominator_rescale_preserves_arithmetic_but_loses_population(self):
        key = ("routing", "imagery")
        record = deepcopy(self.rows[key])
        row = record["result"]["first"]
        row["numerator"] *= 2
        row["denominator"] *= 2
        with self.assertRaises(ValueError):
            replay.check(record, replay.reconstruct()[key])
        with self.assertRaises(ValueError):
            replay.check(record, None)

    def test_bad_operands_rejected_before_rounding(self):
        base = self.rows["selection", "rate"]["result"]["first"]
        for field, value in (("denominator", True), ("denominator", 0), ("scale", False),
                             ("numerator", True), ("value", base["value"]+Fraction(1, 10**10))):
            with self.assertRaises(ValueError):
                replay.operand(base | {field: value}, (base["numerator"], base["denominator"], base["scale"]))

    def test_independent_sources_and_new_weights(self):
        inputs = replay.reconstruct()
        self.assertEqual(inputs["staging", "change"], [(2545, 4364, 100), (2487, 4364, 100)])
        self.assertEqual(inputs["sleepCoverage", "all"], [(417, 2856, 100), (2100, 2856, 100)])
        self.assertEqual(inputs["alarms", "burden"][0][1], inputs["selection", "rate"][1][1])
        self.assertLess(inputs["sleepTransfer", "full-cassette"][1][0], 0)
        self.assertGreater(inputs["sleepTransfer", "full-observed"][1][0], 0)
        with patch.dict(replay.PINS, {"sleep-transitions": "0"*64}), self.assertRaises(ValueError):
            replay.reconstruct()

    def test_means_shifted_together_cannot_pass_with_an_unchanged_difference(self):
        inputs = replay.reconstruct()
        self.assertNotIn(("ivygap", "WT"), inputs)
        key = ("dallas", "Haddition")
        record = deepcopy(self.rows[key])
        for side in ("first", "second"):
            row = record["result"][side]
            row["numerator"] += 1
            row["value"] += 1
        with self.assertRaises(ValueError):
            replay.check(record, inputs[key])

    def test_unknown_formula_changed_effect_and_reversed_operands(self):
        original = replay.reconstruct()
        for key in (("routing", "imagery"), ("selection", "rate"), ("reconstruction", "pre")):
            for mode in ("formula", "effect", "swap"):
                record = deepcopy(self.rows[key])
                result = record["result"]
                if mode == "swap":
                    result["first"], result["second"] = result["second"], result["first"]
                elif mode == "formula":
                    result["formula"] = "Custom expression"
                else:
                    result["effect"] += Fraction(1, 10**9)
                with self.assertRaises(ValueError):
                    replay.check(record, original.get(key))


if __name__ == "__main__":
    unittest.main()
