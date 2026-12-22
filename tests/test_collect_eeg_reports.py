"""Use the bundled public aggregates to exercise recovery without loading scientific packages."""
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import collect_eeg_reports as c


def fixture(task):
    code = ("import {historyTransfer} from './web/lib/history-transfer-evidence.mjs';"
            "console.log(JSON.stringify(historyTransfer."+task+"))")
    return subprocess.check_output(["node", "--input-type=module", "-e", code], cwd=ROOT)


class CollectReports(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.a, self.b, self.dest = (self.root/n for n in ("a", "b", "out"))
        for path in (self.a, self.b, self.dest):
            path.mkdir(mode=0o700)
        self.key = "balance-unilateral.json"
        (self.a/self.key).write_bytes(fixture("unilateral"))

    def run_collect(self):
        return c.collect("refits", self.dest, [self.a, self.b])

    def test_recovery_is_bounded_and_repeatable(self):
        (self.b/"balance-bilateral.json").write_bytes(fixture("bilateral"))
        (self.b/"raw.json").write_bytes(b"private")
        state = self.run_collect()
        self.assertFalse(state["allReportsPresent"])
        self.assertEqual(state["reports"]["balance-unilateral"], "copied")
        self.assertEqual(state["reports"]["unilateral"], "absent")
        self.assertFalse((self.dest/"raw.json").exists())
        out = self.dest/self.key
        inode = out.stat().st_ino
        self.assertNotEqual(inode, (self.a/self.key).stat().st_ino)
        self.assertEqual(self.run_collect()["reports"]["balance-unilateral"], "verified")
        self.assertEqual(out.stat().st_ino, inode)
        (self.a/self.key).write_bytes(b"{}")
        self.assertEqual(out.read_bytes(), fixture("unilateral"))

    def test_conflict_blocks_import_and_preserves_destination(self):
        bad = self.dest/"balance-bilateral.json"
        bad.write_bytes(fixture("unilateral"))
        before = bad.read_bytes()
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_collect()
        self.assertEqual(before, bad.read_bytes())
        self.assertFalse((self.dest/self.key).exists())

    def test_locks_aliases_and_links(self):
        with c.lock(self.a), self.assertRaises(BlockingIOError):
            self.run_collect()
        with self.assertRaises(ValueError):
            c.collect("refits", self.dest, [self.a, self.dest])
        (self.b/self.key).symlink_to(self.a/self.key)
        with self.assertRaises(ValueError):
            self.run_collect()
        self.assertFalse(list(self.dest.iterdir()))


if __name__ == "__main__":
    unittest.main()
