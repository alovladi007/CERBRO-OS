"""Recovery behavior with isolated fixtures. No public downloads in CI."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import sleep_acquire as cli


class SleepRecovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.payload = {"Hypnogram": b"labels", "PSG": b"data"}
        self.spec = {key: (key, hashlib.sha256(value).hexdigest()) for key, value in self.payload.items()}
        self.pairs = {"night": self.spec}
        mock = patch.object(cli.transfer, "inventory", return_value=self.pairs)
        mock.start()
        self.addCleanup(mock.stop)
        (self.root / "index").write_bytes(b"fixture")

    def test_offline_status_and_integrity(self):
        with patch.object(cli, "get", side_effect=AssertionError("network attempted")):
            self.assertFalse(cli.prepare(self.root, 'telemetry', 0)["cacheVerified"])
        with patch.object(cli, "get", side_effect=lambda key, _: self.payload[key]) as get:
            self.assertTrue(cli.prepare(self.root, "telemetry", 1)["cacheVerified"])
            self.assertEqual(get.call_count, 2)
            self.assertTrue(cli.prepare(self.root, "telemetry", 0)["cacheVerified"])
            (self.root / self.spec["PSG"][1]).write_bytes(b"changed")
            with self.assertRaises(ValueError):
                cli.prepare(self.root, "telemetry", 1)
            self.assertEqual(get.call_count, 2)

    def test_resume_partial_pair_without_replacing_the_first_file(self):
        with patch.object(cli, "get", side_effect=[b"labels", OSError("interrupted")]):
            with self.assertRaises(OSError):
                cli.prepare(self.root, "telemetry", 1)
        first = self.root / self.spec["Hypnogram"][1]
        stamp = first.stat().st_ino
        with patch.object(cli, "get", return_value=b"data") as get:
            self.assertTrue(cli.prepare(self.root, "telemetry", 1)["cacheVerified"])
            get.assert_called_once_with(*self.spec["PSG"])
        self.assertEqual(first.stat().st_ino, stamp)

    def test_no_overwrite_or_partial_left_behind(self):
        original = self.root / 'index'
        with self.assertRaises(FileExistsError):
            cli.publish(original, lambda f: f.write(b"wrong"))
        self.assertEqual(original.read_bytes(), b"fixture")
        self.assertEqual(list(self.root.iterdir()), [original])
        original.unlink()
        original.symlink_to(self.root / "missing")
        with self.assertRaises(ValueError):
            cli.prepare(self.root, "cassette", 1)

    def test_partial_feature_cache_is_never_release_evidence(self):
        pairs = dict(self.pairs)
        pairs['other'] = {'PSG': ('x', 'a' * 64)}
        with patch.object(cli.source, "inventory", return_value=pairs):
            (self.root / (self.spec["PSG"][1] + ".npz")).write_bytes(b"exists")
            state = cli.prepare(self.root, "cassette", 0)
            self.assertEqual(state["cachedNights"], 1)
            self.assertFalse(state["featureDigestVerified"])
            self.assertFalse(state["cacheVerified"])
