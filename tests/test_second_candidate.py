"""Tests for the metadata-only ds007558 diagnostic. No test constructs an approval."""
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import second_candidate as c
from bids_release_gate import validate_review


def events(*values):
    return ("\t".join(c.EVENT_HEADER) + "\n" + "".join(
        "\t".join(map(str, row)) + "\n" for row in values)).encode()


class CandidateDiagnostic(unittest.TestCase):
    def test_reject_unsigned_review_and_unbound_tree_before_blob_reads(self):
        with self.assertRaises(ValueError):
            validate_review({}, "eeg")
        for outputs in ([b"wrong", c.COMMIT.encode()], [c.COMMIT.encode(), b"wrong"],
                        [c.COMMIT.encode(), c.COMMIT.encode(), b"changed"]):
            with patch.object(c, "safe_git", side_effect=outputs), patch.object(c.subprocess, "run") as batch:
                with self.assertRaises(ValueError):
                    c.metadata(Path("."))
                batch.assert_not_called()

    def test_locked_sha256_edf_pointers_only(self):
        digest = "a" * 64
        key = f"SHA256E-s123456--{digest}.edf"
        target = f"../../../.git/annex/objects/AA/BC/{key}/{key}"
        self.assertEqual(c.pointer(target.encode()), (123456, digest))
        for bad in [target[3:], "../" + target, target.replace(".edf", ".exe"),
                    target.replace("SHA256E", "MD5E"), target.replace("123456", "0"),
                    target.replace(digest, "b" * 64, 1), target.replace("AA", ".."),
                    target + "/extra", "https://example.invalid/" + key]:
            with self.assertRaises(ValueError):
                c.pointer(bad.encode())

    def test_nominal_continuous_lower_bound(self):
        # A fixed EDF header, 19 signal headers, 5 s at 200 Hz per channel.
        n = 256 * 20 + 2 * 19 * 1000
        self.assertEqual(c.capacity(n, 19, 200, 5), (1000, 1000, 0))
        self.assertEqual(c.capacity(n - 1, 19, 200, 5), (1000, 999, 1))
        self.assertEqual(c.capacity(n, 19, 200, 5.055), (1011, 1000, 418))
        for args in [(n, 19, 200, 5.0001), (n, 19, 200, -1), (n, 0, 200, 5), (256, 19, 200, 5)]:
            with self.assertRaises(ValueError):
                c.capacity(*args)

    def test_events_are_markers_and_duplicate_samples_are_reported(self):
        raw = events((0, 0, "eyes_closed", 65, 0), (.5, 0, "Ojos cerrados", 65, 100),
                     (.5, 0, "discontinuity", 2, 100), (1, 0, "eyes_open", 66, 200),
                     (1.5, 0, "photic stimulation", 5, 300), (2, 0, "other", 90, 400))
        out = c.count_events(raw, 200, 500, 400)
        self.assertEqual(out["rows"], 6)
        self.assertEqual(out["closed"], 2)
        for key in ("open", "extraRowsAtSameSample", "successiveSameEyeFiles", "sameSampleFiles",
                    "photic", "photicFiles", "discontinuities", "bothEyeCodesFiles", "outsideCapacity", "other"):
            self.assertEqual(out[key], 1)

    def test_malformed_markers_cannot_pass(self):
        first = (1, 0, "Ojos abiertos", 66, 200)
        for bad in [(1, 0, "eyes_closed", 66, 200), (.5, 0, "eyes_open", 66, 100),
                    (1, 0, "eyes_open", 66, 201), (1, 1, "eyes_open", 66, 200),
                    (2, 0, "eyes_open", 66, 400), (float("nan"), 0, "eyes_open", 66, 200)]:
            with self.assertRaises(ValueError):
                c.count_events(events(first, bad), 200, 400, 400)
        with self.assertRaises(ValueError):
            c.rows(b"x\tx\n1\t2\n")

    def test_participant_codes_count_once_and_linkage_columns_are_unused(self):
        raw = b"participant_id\tsource_subject\nsub-A\tignored\nsub-B\tignored\n"
        self.assertEqual(c.participants(raw), {"sub-A", "sub-B"})
        with self.assertRaises(ValueError):
            c.participants(raw + b"sub-B\tother\n")
        a, b = (("C3", "C4"), "rest"), (("C4", "C3"), "alias")
        out = c.coverage({"x": {"pre": a, "post": b}, "y": {"pre": a}, "z": {"post": a}})
        self.assertEqual(out, dict(both=1, preOnly=1, postOnly=1, pairsDifferentChannels=1,
                                   pairsTaskNameDiffersFromRest=1))

    @unittest.skipUnless(os.environ.get("DS007558_METADATA"), "Optional pinned metadata clone")
    def test_versioned_public_metadata(self):
        data = c.metadata(c.private(Path(os.environ["DS007558_METADATA"])))
        result = c.summarize(data)
        self.assertEqual(result["decision"], "hold")
        self.assertEqual(result["gates"]["authorization"], "not-assessed")
        self.assertFalse(result["gates"]["wholeReleaseWithin16Files"])
        self.assertEqual(result["inventory"], dict(trackedEntries=853, metadataBytes=1885244,
                         distinctEdfKeys=121, declaredEdfBytes=717853888, logicalBytes=719739132,
                         largestEdfBytes=10295632, smallestEdfBytes=3896320))
        self.assertEqual(result["participants"], dict(distinctBidsCodes=67, both=54, postOnly=12,
                         preOnly=1, pairsDifferentChannels=14, pairsTaskNameDiffersFromRest=3))
        self.assertEqual(result["records"]["belowSignalBytesAlone"], 109)
        self.assertEqual(result["events"]["rows"], 43922)
        self.assertEqual(result["events"]["outsideCapacity"], 0)
        self.assertEqual(result["events"]["bothEyeCodesFiles"], 121)
        self.assertEqual(result["nominalContinuousEdf"]["belowMinimumFiles"], 121)
        exported = json.dumps(result)
        self.assertFalse(any(word in exported for word in ("sub-", "ses-", "source_subject", ".edf", "reviewer")))
        damaged = data.copy()
        keys = [path for path in data if path.endswith(".edf")]
        damaged[keys[0]] = damaged[keys[1]]
        with self.assertRaises(ValueError):
            c.summarize(damaged)


if __name__ == "__main__":
    unittest.main()
