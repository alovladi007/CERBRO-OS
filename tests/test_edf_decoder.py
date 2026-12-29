"""Generated controls only. Never discovers or opens any operator recordings."""
from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import verify_edf_decoder as audit


def field(value, n=8):
    return str(value).ljust(n).encode("ascii")


def recording(flat=False):
    labels = (*audit.LABELS, "aux", "marker")
    sizes = (1000, 1000, 1000, 10, 1)
    n = len(labels)
    header = (field(0) + field("synthetic", 80) + field("CONTROL", 80) + b"01.01.0112.34.56" +
              field(256 * (n + 1)) + field("", 44) + field(4) + field(10) + field(n, 4))
    columns = [(16, labels), (80, [""]*n), (8, ["uV"]*3 + ["mV", "s"]),
               (8, [-100, -300, -50, 0, 0]), (8, [100, 300, 100, 10, 5]),
               (8, [-200, -200, -256, 0, 0]), (8, [200, 200, 255, 10, 5]),
               (80, [""]*n), (8, sizes), (32, [""]*n)]
    header += b"".join(field(x, length) for length, values in columns for x in values)
    payload = bytearray()
    for r in range(4):
        for c, width in enumerate(sizes):
            for j in range(width):
                raw = ((j + r*1000)*(c+5) + r*7 + c) % 401 - 200
                payload += struct.pack("<h", 0 if flat or c > 2 else raw)
    return header + payload


class DecoderTest(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name).resolve()
        self.psg = self.folder/"generated"
        self.hypno = self.folder/"clock"
        self.psg.write_bytes(recording())
        self.hypno.write_bytes(self.psg.read_bytes()[:256])

    def verify_fixture(self):
        pair = []
        initial = {}
        for file in (self.psg, self.hypno):
            digest = sha256(file.read_bytes()).hexdigest()
            target = self.folder/digest
            file.rename(target)
            pair.append(digest)
            initial[target] = audit.stamp(target.lstat())
        return audit.verify_pair(shutil.which("node"), self.folder, initial, pair)

    def test_distinct_calibrations_mixed_rates_partial_records_real_module(self):
        self.assertEqual(len(audit.sources()), len(audit.LOCKS)+len(audit.CODE))
        result = self.verify_fixture()
        self.assertTrue(result["sham"]["passed"] and result["restore"]["passed"])
        self.assertEqual(result["exchange"]["compared"], 3000)
        self.assertEqual(result["delay"]["compared"], 2999)
        self.assertEqual(result["contrast"]["warmupSkipped"], 1)
        self.assertEqual(audit.classify(result, "exchange"), "distinguishable")
        self.assertEqual(audit.classify(result, "delay"), "distinguishable")
        self.assertNotIn("synthetic", json.dumps(result))

    def test_flat_signal_is_a_miss_even_with_agreement(self):
        self.psg.write_bytes(recording(flat=True))
        result = self.verify_fixture()
        for c in audit.CHANGES:
            self.assertEqual(result[c]["failures"], 0)
            self.assertEqual(audit.classify(result, c), "miss")

    def test_order_timing_and_incomplete_layout(self):
        original = self.psg.read_bytes()
        for damaged in (original[:-1], original[:256]+original[272:288]+original[256:272]+original[288:],
                        original[:244]+field(30)+original[252:]):
            self.psg.write_bytes(damaged)
            with self.assertRaises(audit.Stop), self.psg.open("rb") as psg, self.hypno.open("rb") as hypno:
                audit.native(psg, hypno)
        self.psg.write_bytes(original)
        self.hypno.write_bytes(b" "*184)
        with self.assertRaisesRegex(audit.Stop, "origin-clock"), self.psg.open("rb") as psg, self.hypno.open("rb") as hypno:
            audit.native(psg, hypno)

    def test_first_last_and_adjacent_frames_are_distinct(self):
        raw = self.psg.read_bytes()

        def digital():
            with self.psg.open("rb") as psg, self.hypno.open("rb") as hypno:
                return audit.native(psg, hypno)[0]["digital"]

        before = digital()
        for frame, selected in ((974, False), (975, True), (999, True), (1000, True),
                                (3974, True), (3975, False)):
            block, j = divmod(frame, 1000)
            offset = 6*256 + 2*(3011*block + 2000 + j)
            altered = bytearray(raw)
            altered[offset] ^= 1
            self.psg.write_bytes(altered)
            self.assertEqual(digital() != before, selected)

    def test_reject_clock_order_calibration_and_replay_mismatch(self):
        with self.psg.open("rb") as psg, self.hypno.open("rb") as hypno:
            ref, _ = audit.expected(psg, hypno)
        for key in ("records", "digital", "physical", "clock"):
            with self.subTest(key=key), self.assertRaises(audit.Stop):
                audit.compare(ref, {**ref, key: "changed"})
        for case in audit.CASES:
            for key in ref[case]:
                altered = deepcopy(ref)
                altered[case][key] = None
                with self.subTest(case=case, key=key), self.assertRaises(audit.Stop):
                    audit.compare(ref, altered)
        near = deepcopy(ref)
        near["delay"]["rms"] += 1e-13
        audit.compare(ref, near)
        near["delay"]["rms"] += 1e-5
        with self.assertRaises(audit.Stop):
            audit.compare(ref, near)

    def test_inclusive_ranges_and_ties_at_exact_threshold(self):
        check = audit.reference([0]*6, [2, -2, 1, 2, 0, -2])
        self.assertEqual(check["failures"], 4)
        self.assertEqual(check["commonFailures"], 3)
        self.assertEqual(check["worstMs"], 9750)
        bounds = b"[[0,1,9750,9760],[3,3,9780,9780],[5,5,9800,9800]]"
        self.assertEqual(check["boundaries"], sha256(bounds).hexdigest())

    def test_uninformative_or_ambiguous_common_support(self):
        ref = [1, 3, 6]
        swapped = [0, 1, 3]
        result = dict(exchange=audit.reference(ref, swapped), delay=audit.reference(ref, ref, 1),
                      contrast=audit.reference(swapped, ref, 1))
        for key in audit.CHANGES:
            self.assertEqual(audit.classify(result, key), "ambiguous")
        result["exchange"] = audit.reference(ref, [6, 3, 6])
        self.assertEqual(result["exchange"]["failures"], 1)
        self.assertEqual(audit.classify(result, "exchange"), "miss")

    def test_two_nights_required_separate_codes_and_group_only(self):
        with self.psg.open("rb") as psg, self.hypno.open("rb") as hypno:
            sample, _ = audit.expected(psg, hypno)
        missed, ambiguous = deepcopy(sample), deepcopy(sample)
        missed["exchange"]["commonFailures"] = 0
        ambiguous["contrast"]["commonFailures"] = 0
        groups = [[sample, sample]]*20 + [[missed, sample], [sample, ambiguous]]
        report = audit.summarize(groups)
        self.assertEqual(report["nightsBothDistinguishable"], 42)
        self.assertEqual(report["codesBothDistinguishableBothNights"], 20)
        self.assertEqual(report["classifications"]["exchange"], {"miss": 1, "ambiguous": 1, "distinguishable": 42})
        self.assertEqual(report["timestampChecks"], 132000)
        self.assertEqual(report["calibratedValues"], 396000)
        self.assertEqual(report["comparisons"]["contrast"]["compared"], 131956)
        self.assertNotIn(sample["physical"], json.dumps(report))
        self.assertNotIn("worstMs", json.dumps(report))
        for incomplete in (groups[:-1], groups+[[sample]], groups+[[sample, sample]]):
            with self.assertRaises(audit.Stop):
                audit.summarize(incomplete)

    def test_index_pairing_rejects_duplicate_and_cross_pair(self):
        lines, published = [], []
        for i in range(44):
            psg, annotation = f"{2*i:064x}", f"{2*i+1:064x}"
            name = f"sleep-telemetry/ST7{i//2:02d}{i%2+1}J0-"
            lines.extend((psg+"  "+name+"PSG.edf", annotation+"  "+name+"Hypnogram.edf"))
            published.append((psg, annotation))
        raw = "\n".join(reversed(lines)).encode()
        self.assertEqual(len(audit.grouped_pairs(raw, published)), 22)
        with self.assertRaises(audit.Stop):
            audit.grouped_pairs(raw+b"\n"+lines[0].encode(), published)
        crossed = published.copy()
        crossed[0] = (published[0][0], published[1][1])
        with self.assertRaises(audit.Stop):
            audit.grouped_pairs(raw, crossed)

    def test_private_descriptor_rejects_change_alias_and_unexpected_digest(self):
        initial = audit.stamp(self.psg.lstat())
        digest = sha256(self.psg.read_bytes()).hexdigest()
        with self.assertRaisesRegex(audit.Stop, "release-digest"), audit.verified(self.psg, "0"*64, initial):
            self.fail()
        with self.assertRaisesRegex(audit.Stop, "input-change"), audit.verified(self.psg, digest, initial):
            self.psg.write_bytes(recording(flat=True))
        link = self.folder/"alias"
        link.symlink_to(self.psg)
        with self.assertRaises(audit.Stop):
            audit.stamp(link.lstat())
        with self.assertRaises(audit.Stop):
            audit.validate_roots(self.folder, self.folder)

    def test_cli_failure_hides_paths_and_no_details(self):
        proc = subprocess.run([sys.executable, "-I", "-B", str(audit.HERE/"verify_edf_decoder.py"),
                               str(self.folder), str(self.folder)], timeout=10, capture_output=True,
                              env={"PATH": os.defpath})
        self.assertNotEqual(proc.returncode, 0)
        self.assertEqual(proc.stdout, b"")
        self.assertEqual(proc.stderr, b"Stopped at private-directories. Verification incomplete.\n")


if __name__ == "__main__":
    unittest.main()
