"""Tiny generated artifacts only. No development arrays or private receipts required."""
from contextlib import redirect_stdout
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from cryptography.exceptions import InvalidTag

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_run_restore as replay


class LocalRestore(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.run_folder = self.root/"run"
        self.training = self.root/"dev.npz"
        self.backup = self.root/"backup.enc"
        self.target = self.root/"restored"
        self.scratch = self.root/"scratch"
        for folder in ("run", "run/continuous", "run/restart", "scratch"):
            (self.root/folder).mkdir(mode=0o700)
        for name in replay.LIMITS:
            with replay.new_file(self.root/name) as out:
                out.write(("private-generated-"+name).encode())
        self.reference = json.loads((replay.ROOT/"docs/EEG-RESTART-REHEARSAL.json").read_bytes())

    def seal(self):
        return replay.seal(self.training, self.run_folder, self.backup)

    def test_round_trip_checks_every_member_and_preserves_source(self):
        key, nonce, index = self.seal()
        self.assertEqual(len(index), 10)
        self.assertNotIn(b"private-generated", self.backup.read_bytes())
        self.assertEqual(self.backup.stat().st_mode & 0o777, 0o600)
        replay.restore(self.backup, self.target, key, nonce, index)
        restored = replay.snapshot(self.target/"dev.npz", self.target/"run")
        replay.compare(index, restored)
        self.assertEqual(replay.snapshot(self.training, self.run_folder), index)
        with self.assertRaises(ValueError):
            replay.compare(index, index)
        with self.assertRaises(FileExistsError):
            self.seal()
        with self.assertRaises(FileExistsError):
            replay.restore(self.backup, self.target, key, nonce, index)
        (self.target/"dev.npz").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            replay.compare(index, replay.snapshot(self.target/"dev.npz", self.target/"run"))

    def test_wrong_key_or_damage_never_creates_a_restore(self):
        key, nonce, index = self.seal()
        with self.assertRaises(InvalidTag):
            replay.restore(self.backup, self.target, os.urandom(32), nonce, index)
        self.assertFalse(self.target.exists())
        self.backup.write_bytes(self.backup.read_bytes()[:-1])
        with self.assertRaises(InvalidTag):
            replay.restore(self.backup, self.target, key, nonce, index)
        self.assertFalse(self.target.exists())

    def test_authenticated_unknown_member_cannot_choose_an_output_path(self):
        key, nonce = os.urandom(32), os.urandom(12)
        index = replay.snapshot(self.training, self.run_folder)
        with BytesIO() as stream:
            with ZipFile(stream, "w") as z:
                z.writestr("../escape", b"generated")
            with replay.new_file(self.backup) as file:
                file.write(replay.AESGCM(key).encrypt(nonce, stream.getvalue(), None))
        with self.assertRaises(ValueError):
            replay.restore(self.backup, self.target, key, nonce, index)
        self.assertFalse(self.target.exists())
        self.assertFalse((self.root/"escape").exists())

    def test_leases_links_permissions_unrecognized_and_incomplete_sources_fail_closed(self):
        with replay.lease(self.run_folder), self.assertRaises(BlockingIOError):
            with replay.lease(self.run_folder):
                self.fail("Expected second writer refused")
        extra = self.run_folder/"unlisted"
        extra.write_bytes(b"generated")
        with self.assertRaises(ValueError):
            self.seal()
        extra.unlink()
        self.training.chmod(0o644)
        with self.assertRaises(ValueError):
            self.seal()
        self.training.chmod(0o600)
        alias = self.root/"alias"
        os.link(self.training, alias)
        with self.assertRaises(ValueError):
            self.seal()
        alias.unlink()
        alias.symlink_to(self.training)
        with self.assertRaises(ValueError):
            replay.seal(alias, self.run_folder, self.backup)
        (self.run_folder/"paused.npz").unlink()
        with self.assertRaises(ValueError):
            self.seal()
        self.assertFalse(self.backup.exists())

    def test_published_check_allows_only_a_new_verification_clock(self):
        timing = replay.public_record(self.reference, True)
        self.assertGreater(timing["peakKiB"], 0)
        timing["wallMillis"] += 1
        replay.public_record(self.reference, True)
        self.reference["originalTimings"][0]["cpuMillis"] += 1
        with self.assertRaises(ValueError):
            replay.public_record(self.reference, True)
        self.reference["originalTimings"][0]["cpuMillis"] -= 1
        self.reference["stateDigestIdentical"] = False
        with self.assertRaises(ValueError):
            replay.public_record(self.reference, True)

    def test_stage_receipt_projection_must_reproduce_the_published_bytes(self):
        paused = {"epoch":20}
        projection = dict(matched={"tensorsCompared":21}, paused=paused, observed={"epoch":21},
                          validation={key:self.reference[key] for key in ("torchError", "numpyError")})
        results = [{"epochs":40}, {"epochs":20, "paused":paused}, {"epochs":20}, projection]
        for timing, result in zip(self.reference["originalTimings"], results):
            (self.run_folder/(timing["stage"]+".json")).write_text(json.dumps(dict(timing=timing, result=result)))
        (self.run_folder/"plan.json").write_text('{"fixture":true}')
        with patch.object(replay.original, "plan", return_value={"fixture":True}), \
                patch.object(replay, "version", return_value="46.0.3"):
            replay.source_record(self.run_folder)
            (self.run_folder/"plan.json").write_text('{"fixture":false}')
            with self.assertRaises(ValueError):
                replay.source_record(self.run_folder)

    def test_real_verification_launcher_passes_only_recovered_locations(self):
        class Fake:
            returncode = 0

            def __enter__(self):
                return self

            def __exit__(self, *args):
                pass

            def communicate(inner, timeout):
                return json.dumps(self.reference).encode(), None

        with patch.object(replay.subprocess, "Popen", return_value=Fake()) as command:
            replay.verify_copy(self.target)
        args, options = command.call_args
        self.assertEqual(args[0][1:3], ["-I", "-B"])
        self.assertEqual(args[0][-3:], [str(self.target/"dev.npz"), str(self.target/"run"), "--verify-only"])
        self.assertEqual(options["cwd"], self.target)
        self.assertEqual(options["env"]["OMP_NUM_THREADS"], "1")
        self.assertFalse(any(k in options["env"] for k in ("PYTHONPATH", "DATABASE_URL", "GITHUB_TOKEN")))
        self.assertFalse(any(v in args[0] for v in (str(self.training), str(self.run_folder))))

    def test_drill_cleans_temporary_material_and_detects_source_change(self):
        def verify(target):
            self.assertTrue((target/"dev.npz").exists())
            return self.reference["recheckTiming"]

        def unstable(target):
            self.training.write_bytes(b"unexpected generated update")
            return verify(target)

        free = type("Disk", (), {"free": 10**9})()
        with patch.object(replay, "environment"), patch.object(replay.shutil, "disk_usage", return_value=free), \
                patch.object(replay, "source_record"), patch.object(replay, "verify_training"), \
                patch.object(replay, "verify_copy", side_effect=verify):
            result = replay.drill(self.training, self.run_folder, self.scratch)
            self.assertTrue(result["publishedSummaryReproduced"])
            self.assertIsNone(result["backupDurability"])
            self.assertEqual(list(self.scratch.iterdir()), [])
            self.assertNotIn(self.temp.name, json.dumps(result))
            with patch.object(replay, "verify_copy", side_effect=unstable), self.assertRaises(ValueError):
                replay.drill(self.training, self.run_folder, self.scratch)
            self.assertEqual(list(self.scratch.iterdir()), [])

    def test_cli_does_not_echo_private_exceptions(self):
        stream = StringIO()
        with patch.object(sys, "argv", ["test", "/generated", "/private", "/data"]), \
                patch.object(replay, "drill", side_effect=ValueError("sensitive")), redirect_stdout(stream):
            self.assertEqual(replay.main(), 1)
        self.assertEqual(json.loads(stream.getvalue()), {"ok":False, "status":"local-restore-not-verified"})


if __name__ == "__main__":
    unittest.main()
