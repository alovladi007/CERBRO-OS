"""Offline replay gates. Only the explicitly enabled final test opens a licensed annotation directory."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import neonatal_intervals as study

RELEASE = Path(__file__).resolve().parents[1]/"docs/NEONATAL-INTERVAL-RESULTS.json"
DIGEST = "24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7"


def published():
    raw = RELEASE.read_bytes()
    if sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Interval aggregate digest changed")
    report = json.loads(raw)
    if report["checks"]["identicalProcesses"] != 2 or study.encode(report) != raw:
        raise ValueError("A verified two-process release is required")
    return report


def generated_cohort():
    """Arbitrary invented patterns at the required shape. Never use the public rating distribution."""
    tracks = []
    for i in range(79):
        track = np.zeros((3, 5099+(i < 4)), dtype=np.int8)
        if i < 57:
            track[i % 3, :2] = 1
            track[:, -5:] = 1
        tracks.append(track)
    # Keep the simulated cohort size fixed without altering any positive time.
    delta = 402825-sum(t.shape[1] for t in tracks)
    tracks[-1] = np.zeros((3, tracks[-1].shape[1]+delta), dtype=np.int8)
    combined = np.concatenate(tracks, axis=1)
    known = study.frozen()
    known["votes"] = [int(np.count_nonzero(combined.sum(axis=0) == k)) for k in range(4)]
    tables = []
    for name, (left, right) in zip(("AB", "AC", "BC"), ((0, 1), (0, 2), (1, 2)), strict=True):
        table = [[int(np.sum((combined[left] == a) & (combined[right] == b))) for b in range(2)] for a in range(2)]
        known["pairs"][name]["cells"] = table
        tables.append(table)
    known["all"]["cells"] = np.sum(tables, axis=0).tolist()
    return tracks, 2445117, known


class ReplayTests(unittest.TestCase):
    def test_published_aggregate_bound_to_analysis_and_prior_evidence(self):
        report = published()
        prior = study.frozen()
        self.assertEqual(report["schema"], study.SCHEMA)
        self.assertEqual(report["protocol"], study.PLAN)
        self.assertEqual(report["codeSha256"], sha256(study.HERE.read_bytes()).hexdigest())
        self.assertEqual(report["supportingSha256"], study.PINS)
        self.assertEqual(report["priorProtocol"], prior["protocol"])
        for key in ("files", "votes", "source", "version", "license", "doi", "descriptor"):
            self.assertEqual(report[key], prior[key])
        for key, value in prior["coverage"].items():
            self.assertEqual(report["coverage"][key], value)
        self.assertEqual(report["bootstrap"]["draws"], study.DRAWS)
        self.assertEqual(report["bootstrap"]["seed"], study.SEED)
        self.assertEqual(report["checks"]["generatedControls"], study.generated_controls())
        self.assertEqual(report["rules"]["third"]["matchedTrios"], 182)
        self.assertIsNone(report["rules"]["third"]["unmatchedBreakdown"])

    def test_original_commitments_and_reject_changed_pin(self):
        prior = study.frozen()
        self.assertEqual(prior["protocol"], "5640a28f4b61e2a7d73736eab1907c52b56b4609")
        self.assertEqual(study.PLAN, "99a6221819458bdf0043dd00e12a71db26c49205")
        self.assertEqual(study.PINS["docs/NEONATAL-INTERVAL-PLAN.md"],
                         "097fe737b69bc6abc3774cbf52ad5d4161ce00ff77eac653768468e88b839b67")
        self.assertIn("annotations_2017_A_fixed.csv", prior["files"])
        self.assertNotIn("annotations_2017_A.csv", prior["files"])
        self.assertEqual(set(prior["files"]), set(study.prior.source.PINS))
        for name in study.PINS:
            with patch.dict(study.PINS, {name: "0"*64}), self.assertRaises(ValueError):
                study.frozen()

    def test_missing_partial_damaged_and_linked_cache_rejected(self):
        with TemporaryDirectory() as directory, patch.object(study.prior.source, "fetch") as download:
            root = Path(directory).resolve()
            root.chmod(0o755)
            with self.assertRaisesRegex(ValueError, "Private staged"):
                study.inputs(root)
            root.chmod(0o700)
            with self.assertRaisesRegex(ValueError, "Invalid staged"):
                study.inputs(root)
            first = next(iter(study.prior.source.SHA256))
            path = root/first
            path.write_bytes(bytes(study.prior.source.PINS[first][0]))
            with self.assertRaisesRegex(ValueError, "digest mismatch"):
                study.inputs(root)
            second = root/"copy"
            path.rename(second)
            path.symlink_to(second)
            with self.assertRaisesRegex(ValueError, "Invalid staged"):
                study.inputs(root)
            path.unlink()
            path.hardlink_to(second)
            with self.assertRaisesRegex(ValueError, "Invalid staged"):
                study.inputs(root)
            download.assert_not_called()

    def test_generated_cohort_reconciliation_and_failure_before_interval_analysis(self):
        tracks, padding, known = generated_cohort()
        study.reconcile(tracks, padding, known)
        for bad_tracks, bad_padding in [(tracks, 0), (tracks[1:], padding), (tracks[::-1]+tracks[:1], padding)]:
            with self.assertRaises(ValueError):
                study.reconcile(bad_tracks, bad_padding, known)
        tracks[0][1, 3] = -1
        with self.assertRaisesRegex(ValueError, "Missing"):
            study.reconcile(tracks, padding, known)
        tracks[0][1, 3] = 0
        # Swapping observers in one recording preserves all vote totals but changes pair tables.
        tracks[0] = tracks[0][[1, 0, 2]]
        with self.assertRaisesRegex(ValueError, "second-level"):
            study.reconcile(tracks, padding, known)
        with patch.object(study, "environment", return_value={}), patch.object(study, "inputs"), \
                patch.object(study.prior, "read", return_value=(tracks, padding)), \
                patch.object(study, "recording") as intervals:
            with self.assertRaisesRegex(ValueError, "second-level"):
                study.evaluate(Path("/unused"))
            intervals.assert_not_called()

    def test_generated_end_to_end_in_memory_report_and_postcheck(self):
        tracks, padding, known = generated_cohort()
        with patch.object(study, "environment", return_value={}), \
                patch.object(study, "frozen", return_value=known) as pins, \
                patch.object(study, "inputs") as gate, \
                patch.object(study.prior, "read", return_value=(tracks, padding)):
            result = study.evaluate(Path("/unused"))
            self.assertEqual((pins.call_count, gate.call_count), (2, 2))
            self.assertEqual(result["coverage"]["positiveIntervals"], 57*4)
            self.assertEqual(result["rules"]["third"]["recordingMean"]["value"], .75)
            self.assertEqual(result["checks"]["identicalProcesses"], 1)
            raw = study.encode(result)
            self.assertLess(len(raw), 32768)
            self.assertNotIn(b"/unused", raw)
            # Aggregate release format is deliberately narrow. Reject arrays of scores, intervals or IDs.
            def aggregate_only(value):
                if isinstance(value, list):
                    self.assertLessEqual(len(value), 4)
                    for child in value:
                        aggregate_only(child)
                elif isinstance(value, dict):
                    for child in value.values():
                        aggregate_only(child)
            aggregate_only(json.loads(raw))
            gate.side_effect = [None, ValueError("changed")]
            with self.assertRaisesRegex(ValueError, "changed"):
                study.evaluate(Path("/unused"))

    def test_coordinator_compares_bytes_before_releasing_output(self):
        report = dict(schema=study.SCHEMA, protocol=study.PLAN, checks={"identicalProcesses": 1},
                      codeSha256=sha256(study.HERE.read_bytes()).hexdigest())
        raw = study.encode(report)
        with patch.object(study, "_worker", return_value=raw) as worker:
            result = json.loads(study.repeated(Path("/unused")))
            self.assertEqual(worker.call_count, 2)
            self.assertEqual(result["checks"]["identicalProcesses"], 2)
        with patch.object(study, "_worker", side_effect=[raw, raw+b"\n"]), self.assertRaisesRegex(ValueError, "differs"):
            study.repeated(Path("/unused"))
        for change in (dict(codeSha256="0"*64), dict(protocol="0"*40), dict(schema="other")):
            with patch.object(study, "_worker", return_value=study.encode({**report, **change})), \
                    self.assertRaisesRegex(ValueError, "changed"):
                study.repeated(Path("/unused"))

    def test_cli_no_partial_results_or_path_on_input_failure(self):
        with TemporaryDirectory() as directory:
            private = Path(directory)/"sensitive-marker"
            private.mkdir(mode=0o700)
            child = subprocess.run([sys.executable, "-I", "-B", str(study.HERE), str(private)],
                                   capture_output=True, check=False, timeout=60)
            self.assertNotEqual(child.returncode, 0)
            self.assertEqual(child.stdout, b"")
            self.assertIn(b"No interval report", child.stderr)
            self.assertNotIn(b"sensitive-marker", child.stderr)
            self.assertNotIn(bytes(directory, "utf8"), child.stderr)
            self.assertEqual(list(private.iterdir()), [])

    @unittest.skipUnless(os.environ.get("CEREBRO_NEONATAL_CACHE"), "private annotation cache not supplied")
    def test_private_replay(self):
        # A single pass lets the protected suite prohibit arbitrary subprocesses.
        # Publication additionally requires the two fresh interpreters of the dedicated CLI.
        reference = published()
        report = study.evaluate(Path(os.environ["CEREBRO_NEONATAL_CACHE"]))
        self.assertEqual(report["checks"]["identicalProcesses"], 1)
        # Require exact equality except for the additional CLI replication attestation.
        reference["checks"]["identicalProcesses"] = 1
        self.assertEqual(study.encode(report), study.encode(reference))
        self.assertEqual(report["files"], study.frozen()["files"])
        self.assertEqual(report["coverage"]["unanimousPositiveSeconds"], 39259)
        for rule in study.RULES:
            detail = report["rules"][rule]
            mean = detail["recordingMean"]
            self.assertEqual((mean["defined"], mean["undefined"]), (57, 22))
            self.assertTrue(0 <= mean["bootstrap95"][0] <= mean["bootstrap95"][1] <= 1)
            self.assertEqual(3*detail["matchedTrios"]+detail["unmatchedIntervals"], detail["positiveIntervals"])
        observed = report["rules"]["third"]["recordingMean"]["value"]
        reversed_mean = report["control"]["recordingMean"]["value"]
        self.assertAlmostEqual(report["control"]["differencePoints"]["value"], 100*(observed-reversed_mean))


if __name__ == "__main__":
    unittest.main()
