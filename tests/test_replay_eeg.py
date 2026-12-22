"""Check interrupted runs and fail-closed verification without publisher access."""
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import replay_eeg as r


class VerifiedReplay(unittest.TestCase):
    def test_interruption_keeps_only_completed_work(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            def partial(*args, stdout, **kwargs):
                stdout.write(b'{"partial":')
                raise subprocess.CalledProcessError(1, "fit")
            with patch.object(r.subprocess, "run", side_effect=partial), self.assertRaises(subprocess.CalledProcessError):
                r.checkpoint("pca", ["covariance_pca.py"], root, root)
            self.assertEqual(list(root.iterdir()), [])

    def test_mismatch_blocks_publication_and_retains_old_report(self):
        with TemporaryDirectory() as d:
            root = Path(d)
            path = root/"pca.json"
            path.write_bytes(b"unchanged")
            with patch.object(r, "verify", side_effect=ValueError("mismatch")), self.assertRaises(ValueError):
                r.checkpoint("pca", ["covariance_pca.py"], root, root)
            self.assertEqual(path.read_bytes(), b"unchanged")
            path.unlink()
            with patch.object(r, "verify", side_effect=ValueError("mismatch")), patch.object(r.subprocess, "run"), self.assertRaises(ValueError):
                r.checkpoint("pca", ["covariance_pca.py"], root, root)
            self.assertFalse(path.exists())

    def test_only_missing_work_restarts(self):
        with TemporaryDirectory() as src, TemporaryDirectory() as out:
            root = Path(out)
            (root/"calibration.json").write_bytes(b"existing")
            with patch("graz_b_input.stage", return_value={"complete":True}), patch.object(r, "verify") as check, \
                    patch.object(r.subprocess, "run") as fit:
                state = r.run("graz", Path(src), root, status=True)
                self.assertFalse(state["complete"])
                fit.assert_not_called()
                state = r.run("graz", Path(src), root)
                self.assertTrue(state["complete"])
                self.assertEqual(state["reports"], dict(calibration="verified", matched="created"))
                self.assertEqual(fit.call_count, 1)
                self.assertEqual(check.call_count, 3)
                self.assertEqual((root/"calibration.json").read_bytes(), b"existing")

    def test_cache_worker_is_offline_by_default_and_failures_stop_fitting(self):
        with TemporaryDirectory() as src, patch.object(r.subprocess, "run") as call:
            call.return_value = subprocess.CompletedProcess([], 0, stdout=b'{"complete": true}')
            self.assertTrue(r.motor_state(Path(src), "refits", False, 20, 2)["complete"])
            args = call.call_args.args[0]
            self.assertIn("--offline", args)
            self.assertIn("--status", args)
            self.assertNotIn("--imagery-only", args)
            call.return_value = subprocess.CompletedProcess([], 1, stdout=b'{"complete": true}')
            with self.assertRaises(ValueError):
                r.motor_state(Path(src), "imagery", True, 3, 1)
            args = call.call_args.args[0]
            self.assertNotIn("--offline", args)
            self.assertIn("--imagery-only", args)

    def test_refits_require_full_release_and_each_task_resumes_separately(self):
        with TemporaryDirectory() as src, TemporaryDirectory() as out:
            root, source = Path(out), Path(src)
            with patch.object(r, "motor_state", return_value={"complete":False,"imageryRemaining":0}) as inspect, \
                    patch.object(r, "verify"), patch.object(r.subprocess, "run") as fit:
                self.assertFalse(r.run("refits", source, root)["complete"])
                fit.assert_not_called()
                inspect.return_value = {"complete":True}
                (root/"balance-unilateral.json").write_bytes(b"saved")
                state = r.run("refits", source, root)
                self.assertTrue(state["complete"])
                self.assertEqual(state["reports"]["balance-unilateral"], "verified")
                self.assertEqual(fit.call_count, 3)
                self.assertEqual(fit.call_args.args[0][-1], "bilateral")
                self.assertTrue(r.run("refits", source, root, status=True)["complete"])
                self.assertEqual(fit.call_count, 3)

    def test_empty_motor_status_and_path_guards(self):
        with TemporaryDirectory() as src, TemporaryDirectory() as out:
            source, output = Path(src), Path(out)
            for args in (dict(fetch=True, status=True), dict(workers=9), dict(limit=0)):
                with self.assertRaises(ValueError):
                    r.run("motor", source, output, **args)
            with self.assertRaises(ValueError):
                r.run("motor", source, source)
            with r.lock(output), self.assertRaises(BlockingIOError):
                r.run("graz", source, output)
            os.symlink(source/"missing", output/"matched.json")
            with self.assertRaises(ValueError):
                r.run("graz", source, output, status=True)


if __name__ == "__main__":
    unittest.main()
