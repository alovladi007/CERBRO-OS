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
