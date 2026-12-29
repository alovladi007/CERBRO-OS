"""Verify reviewed local reports without importing studies or opening research inputs."""
from hashlib import sha256
import json
from pathlib import Path
import shlex
import unittest


ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"


class PublicOperatorEvidence(unittest.TestCase):
    def report(self, name, digest):
        raw = (DOCS / name).read_bytes()
        self.assertEqual(sha256(raw).hexdigest(), digest)
        return json.loads(raw)

    def test_one_restore_is_consistent_with_its_limits_and_elapsed_times(self):
        data = self.report("EEG-RUN-RESTORE.json", "9584bf5c0e6231ee961fd65a623bc40d0b0b6951c375e0376434e47020437e80")
        runner = (ROOT / "scripts/eeg_run_restore.py").read_bytes()
        self.assertEqual(sha256(runner).hexdigest(),
                         "7a6d0dca9518c9fa3fe83bdfd30bc76f6620d59ae2addbef5f0048f098fedae6")
        self.assertEqual(data["schema"], "cerebro-eeg-local-restore-v1")
        self.assertEqual((data["designSlots"], data["filesCompared"], data["additionalTrainingEpochs"]), (1, 10, 0))
        for field in ("encryptedReadback", "distinctRestoredFiles", "restoredFilesStable", "originalFilesStable",
                      "publishedSummaryReproduced", "temporaryDirectoryRemoved"):
            self.assertIs(data[field], True)
        self.assertIs(data["crossHost"], False)
        self.assertIsNone(data["independentOperator"])
        self.assertIsNone(data["backupDurability"])
        wall = data["wallMillis"]
        phases = [wall[k] for k in ("checkAndSeal", "restoreAndCompare", "replay", "finalChecksAndCleanup")]
        self.assertTrue(all(t > 0 for t in phases))
        self.assertAlmostEqual(wall["total"], sum(phases), delta=.003)
        worker = data["verificationProcess"]
        self.assertTrue(0 < worker["cpuMillis"] <= worker["wallMillis"] <= wall["replay"])
        self.assertTrue(min(worker["peakKiB"], data["supervisorPeakKiB"]) > 0)

    def test_serial_qualification_totals_and_documented_selection(self):
        data = self.report("PRIVATE-QUALIFICATION-17.json",
                           "2b7a319d58a694b2a208d73de48ad137fb1010a57e934e0f02d2261f781bd830")
        self.assertEqual(data["schema"], "cerebro-private-qualification-v1")
        self.assertIs(data["ok"], True)
        self.assertEqual([data[k] for k in ("selectedMethods", "passed", "skipped", "failed")], [17, 17, 0, 0])
        self.assertEqual(data["outcomes"], {"passed": 17})
        methods = data["methods"]
        self.assertEqual(len(methods), len({row["suite"] for row in methods}))
        self.assertEqual(len(methods), data["passed"])
        for row in methods:
            self.assertEqual(set(row), {"suite", "runtime", "status", "wallMillis", "peakKiB"})
            self.assertRegex(row["suite"], r"^test_[a-z0-9_]+$")
            self.assertEqual(row["status"], "passed")
            self.assertGreater(min(row["wallMillis"], row["peakKiB"]), 0)
        for runtime, n, total, peak in (("regression", 7, 219382, 259884), ("encoder", 10, 125484, 177308)):
            rows = [row for row in methods if row["runtime"] == runtime]
            self.assertEqual((len(rows), sum(row["wallMillis"] for row in rows), max(row["peakKiB"] for row in rows)),
                             (n, total, peak))
        self.assertEqual(max(row["peakKiB"] for row in methods), data["peakKiB"])
        self.assertAlmostEqual(sum(row["wallMillis"] for row in methods), data["wallMillis"], delta=10)
        # Parse only the example, never run it. Preserve ordering and the original eleven explicit inputs.
        example = (DOCS / "PRIVATE-QUALIFICATION.md").read_text().split("```sh\n", 1)[1].split("```", 1)[0]
        args = shlex.split(example.replace("\\\n", ""))
        suites = [args[i+1] for i, arg in enumerate(args) if arg == "--suite"]
        inputs = [args[i+1] for i, arg in enumerate(args) if arg == "--input"]
        self.assertEqual(suites, [row["suite"] for row in methods])
        self.assertCountEqual(inputs, ["CEREBRO_ANEURYSM_CACHE", "CEREBRO_EPI_WATER_CACHE", "DS004148_METADATA",
                                      "DS004148_ORDER_METADATA", "DS007558_METADATA", "CHB_ANNOTATIONS_DIR",
                                      "CHB_SIGNAL_DIR", "CEREBRO_NEONATAL_CACHE", "CEREBRO_CONTRAST_CACHE",
                                      "PHANTOM_SHIFT_KIT", "STATE_REPLAY_DIR"])

    def test_separate_three_method_selection_matches_public_preview(self):
        preview = self.report("PRIVATE-SELECTION-3.json",
                              "372cca123c1f2222f7b6ee12c32c45a0f9665a140a328a57f26f237614dc3a81")
        result = self.report("PRIVATE-QUALIFICATION-3.json",
                             "603f532e6152200ea39a09e5e150985097f26403162017571e38e02b6fb2d6ab")
        selected = preview["selection"]
        expected = sha256(json.dumps(selected, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.assertEqual(expected, preview["selectionSha256"])
        self.assertEqual(expected, result["selectionSha256"])
        self.assertEqual([result[k] for k in ("selectedMethods", "passed", "skipped", "failed")], [3, 3, 0, 0])
        self.assertEqual(result["outcomes"], {"passed": 3})
        self.assertEqual([(m["suite"], m["runtime"]) for m in result["methods"]],
                         [(m["suite"], m["runtime"]) for m in selected["methods"]])
        self.assertTrue(all(m["status"] == "passed" for m in result["methods"]))
        self.assertEqual(result["wallMillis"], sum(m["wallMillis"] for m in result["methods"]))
        self.assertEqual(result["peakKiB"], max(m["peakKiB"] for m in result["methods"]))

    def test_phantom_and_cork_match_their_separate_reviewed_selection(self):
        preview = self.report("PRIVATE-SELECTION-2.json",
                              "a9c30c0f53df44a9e952a65ef97af3f8a2b3be27abdb7901dc53d36741c035c2")
        result = self.report("PRIVATE-QUALIFICATION-2.json",
                             "9294e789f58b909dcaf769cf019b6d34f750ee8c27cfdbef97c4d4806732f551")
        selected = preview["selection"]
        expected = sha256(json.dumps(selected, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
        self.assertEqual(expected, preview["selectionSha256"])
        self.assertEqual(expected, result["selectionSha256"])
        self.assertIs(result["ok"], True)
        self.assertEqual([result[k] for k in ("selectedMethods", "passed", "skipped", "failed")], [2, 2, 0, 0])
        self.assertEqual(result["outcomes"], {"passed": 2})
        self.assertEqual([(m["method"], m["inputs"], m["runtime"]) for m in selected["methods"]], [
            ("test_fmri_stability.Frozen.test_verified_release_replay", ["CEREBRO_EPI_WATER_CACHE"], "regression"),
            ("test_cork_continuity.ContinuityTests.test_private_replay", ["CEREBRO_CORK_SUMMARIES"], "encoder")])
        self.assertEqual([(m["suite"], m["runtime"]) for m in result["methods"]],
                         [(m["suite"], m["runtime"]) for m in selected["methods"]])
        self.assertTrue(all(m["status"] == "passed" for m in result["methods"]))
        self.assertEqual(result["wallMillis"], sum(m["wallMillis"] for m in result["methods"]))
        self.assertEqual(result["peakKiB"], max(m["peakKiB"] for m in result["methods"]))


if __name__ == "__main__":
    unittest.main()
