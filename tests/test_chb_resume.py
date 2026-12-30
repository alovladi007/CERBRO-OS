"""Use the published coverage and generated acquisition controls, without downloading."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from io import StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


TESTS = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS.parent / "scripts"))
sys.path.insert(0, str(TESTS))
import chb_resume as planner
from test_chb_extension_report import synthetic


class ResumeTests(unittest.TestCase):
    def test_public_snapshot_reconciles_prior_and_denominators(self):
        with patch.object(planner.driver.study, "snapshot", side_effect=AssertionError):
            result = planner.published(12)
        self.assertEqual(result["verified"]["files"], 213)
        self.assertEqual(result["requiredRecordings"],
                         {"eventSensitivity": 4, "negativeAlarmBurden": 256, "overallAlarmBurden": 260})
        self.assertEqual(result["minimumSlices"], 23)
        self.assertEqual(result["maxNewReceiptPayloadBytes"], 260 * 4096)
        self.assertNotIn("windows", result)
        self.assertNotIn("receiptSetSha256", result)
        self.assertEqual(planner.published(1)["minimumSlices"], 260)
        for key in ("files", "events", "negativeFiles", "summarySeconds"):
            wrong = dict(result["missing"])
            wrong[key] += 1
            with self.assertRaises(ValueError):
                planner.summary(result["frame"], result["verified"], wrong, 12)

    def test_slice_boundaries_gaps_and_complete_inputs(self):
        records, rows, _ = synthetic()
        ordered = list(planner.driver.study.order(records))
        pending = [0, 2, 11, 12, 89, 91, 92, 103, 472]
        receipts = set(rows).difference(ordered[i].digest for i in pending)
        plans = planner.slices(records, receipts, 12)
        self.assertEqual([(w["begin"], w["count"], w["outstanding"]) for w in plans],
                         [(0, 12, 3), (12, 1, 1), (89, 3, 2), (92, 12, 2), (472, 1, 1)])
        self.assertEqual(planner.slices(tuple(reversed(records)), receipts, 12), plans)
        self.assertEqual(planner.slices(records, set(rows), 12), [])
        self.assertEqual([w["begin"] for w in planner.slices(records, receipts, 1)], pending)
        for invalid in (True, 0, 13, 1.5):
            with self.assertRaises(ValueError):
                planner.slices(records, receipts, invalid)
        for bad, keys in ((records + records[:1], receipts), (records, receipts | {"extra"})):
            with self.assertRaises(ValueError):
                planner.slices(bad, keys, 12)

    def test_rehearsal_excludes_prior_receipts_and_private_details(self):
        records, rows, prior = synthetic()
        previous = {k: rows[k] for k in prior}
        # Generated rows are tested here only as a control of the plan writer.
        snap = (records, previous, {}, {"protocol": "test"}, previous)
        with TemporaryDirectory() as tmp, patch.object(planner.driver.study, "snapshot", return_value=snap) as read, \
                patch.object(planner.driver.study, "one", side_effect=AssertionError):
            meta, source, receipts, target = [Path(tmp).resolve() / k for k in ("meta", "prior", "ext", "resumes")]
            for folder in (meta, source, receipts, target):
                folder.mkdir(mode=0o700)
            out = target / "plan.json"
            planner.private(meta, source, receipts, out, 12)
            self.assertEqual(read.call_count, 2)
            plan = planner.driver.study.original.load(out)
            self.assertEqual(plan["verified"]["files"], 30)
            self.assertEqual(sum(row["outstanding"] for row in plan["windows"]), 443)
            self.assertEqual(out.stat().st_mode & 0o077, 0)
            raw = out.read_text()
            for private in (str(meta), str(target), records[0].digest, "private-generated-path",
                            "latencies", "matched", "threshold", "metrics"):
                self.assertNotIn(private, raw)
            with self.assertRaises(ValueError):
                planner.private(meta, source, receipts, out, 12)
            self.assertEqual(out.read_text(), raw)
            with self.assertRaises(ValueError):
                planner.private(meta, source, receipts, receipts / "plan.json", 12)
            self.assertFalse(any(receipts.iterdir()))
            changed = deepcopy(snap)
            changed[-1].pop(next(iter(prior)))
            read.side_effect = [snap, changed]
            with self.assertRaisesRegex(ValueError, "changed during verification"):
                planner.private(meta, source, receipts, target / "stale.json", 12)
            self.assertEqual(list(target.iterdir()), [out])

    def test_failure_does_not_print_sensitive_paths(self):
        with TemporaryDirectory() as root, patch.object(sys, "argv", ["tool", "--private"] + [root] * 4), \
                redirect_stdout(StringIO()) as out, redirect_stderr(StringIO()) as err:
            with self.assertRaises(SystemExit) as stopped:
                planner.main()
            self.assertNotIn(root, str(stopped.exception) + out.getvalue() + err.getvalue())
            self.assertFalse(list(Path(root).iterdir()))


if __name__ == "__main__":
    unittest.main()
