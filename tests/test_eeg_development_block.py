"""Check only synthetic scheduler metadata, ranges and local file boundaries."""
from hashlib import sha256
from itertools import combinations
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import eeg_development_block as block


def state(fold, count, partial=0):
    paired = [0] * 5
    paired[fold - 1] = count // 2
    return {"completed": {"verified": {"pre": (count+1)//2, "post": count//2},
                          "pairedByFold": paired}, "partialFits": int(bool(partial)), "savedEpochs": partial,
            "remainingEpochs": 4000 - 40 * count - partial}


class DevelopmentTests(unittest.TestCase):
    def test_plan(self):
        self.assertEqual(sha256((ROOT / "docs/EEG-DEVELOPMENT-REBUILD-PLAN.md").read_bytes()).hexdigest(),
                         block.PLAN_DIGEST)
        self.assertEqual(block.digest(ROOT / "scripts/eeg_restart_rehearsal.py"), block.REHEARSAL)

    def test_all_slots_assigned_once(self):
        parts = [block.expected(i) for i in range(1, 6)]
        self.assertTrue(all(len(part) == 20 for part in parts))
        for a, b in combinations(parts, 2):
            self.assertFalse(a & b)
        self.assertEqual(set.union(*parts), {f"{window}-{s}" for window in ("pre", "post")
                                             for s in range(6100, 6150)})
        for invalid in (True, 0, 6, 1.5, "3"):
            with self.assertRaises(ValueError):
                block.expected(invalid)

    def test_checkpoints_cannot_cross_fold_or_use_links(self):
        with TemporaryDirectory() as root:
            folder = Path(root)
            good = folder / "post-6149.epoch.npz"
            good.touch(mode=0o600)
            block.layout(folder, 5)
            with self.assertRaises(ValueError):
                block.layout(folder, 4)
            link = folder / "pre-6149.npz"
            link.symlink_to(good)
            with self.assertRaises(ValueError):
                block.layout(folder, 5)
            link.unlink()
            good.chmod(0o644)
            with self.assertRaises(ValueError):
                block.layout(folder, 5)

    def test_terminal_snapshot_does_not_count_as_selected_model(self):
        report = block.positions(state(2, 19, 40), 2)
        self.assertEqual(report["pairs"], 9)
        self.assertEqual(report["fits"], 19)
        self.assertEqual(report["completedEpochs"], 800)
        self.assertEqual(report["missingFits"], 0)
        self.assertEqual(block.positions(state(2, 20), 2)["pairs"], 10)
        for bad in (state(1, 20), state(2, 21), state(2, 20, 1), state(2, 5, 41),
                    dict(state(2, 6), remainingEpochs=0)):
            with self.assertRaises(ValueError):
                block.positions(bad, 2)
