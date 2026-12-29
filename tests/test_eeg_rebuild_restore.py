"""Generated toy arrays, including a partially trained fold. No private runs."""
from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np
from cryptography.exceptions import InvalidTag

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/"scripts"), str(ROOT/"tests")]
import eeg_rebuild_restore as drill
import eeg_recovery as recovery
from test_eeg_development_progress import generated, LOCK, save, receipt, point
from test_eeg_fit_audit import write
from test_eeg_recovery import snapshot


@contextmanager
def fixture():
    ids = np.repeat(np.arange(60), [44]*8+[45]*52)
    arrays = dict(pre=np.zeros(10), post=np.ones(10), ids=ids, y=np.arange(2692)%2)
    with generated() as tmp, TemporaryDirectory() as work, \
            patch.object(drill.progress, "binding", return_value=(LOCK, drill.INSPECTOR)), \
            patch.object(drill, "version", return_value="46.0.3"), \
            patch.object(recovery.cache, "load", return_value=arrays):
        tmp.scratch = Path(work).resolve()
        tmp.path = tmp.root/"fold-1"/"checkpoints"
        tmp.completed = write(tmp.path, 6100, "pre", 68)
        tmp.completed.chmod(0o600)
        tag = dict(recovery.tags(arrays)["post"], seed=6100)
        tmp.partial = tmp.path/"post-6100.epoch.npz"
        tmp.partial.write_bytes(snapshot(tag, 13))
        tmp.partial.chmod(0o600)
        save(tmp.path.parent/"block-1111111111111111111.json", receipt(point(0), point(1)))
        yield tmp


class TestRebuildDrill(unittest.TestCase):
    def test_exact_pins(self):
        for filename, pin in (("eeg_development_progress.py", drill.INSPECTOR), ("eeg_run_restore.py", drill.ORIGINAL)):
            self.assertEqual(sha256((ROOT/"scripts"/filename).read_bytes()).hexdigest(), pin)

    def test_readback_keeps_completed_fit_and_untimed_epoch_state(self):
        with fixture() as f:
            def current():
                return {p: p.read_bytes() for p in f.root.rglob("*") if p.is_file()}
            before = current()
            result = drill.drill(f.cache, f.root, f.scratch)
            self.assertEqual(before, current())
            self.assertFalse(list(f.scratch.iterdir()))
            self.assertEqual(result["filesCompared"], 8)
            self.assertEqual(result["receiptsCompared"], 1)
            self.assertEqual(result["completedFits"], 1)
            self.assertEqual(result["completePairs"], 0)
            self.assertEqual(result["partialFits"], 1)
            self.assertEqual(result["absentFits"], 98)
            self.assertEqual(result["completedEpochs"], 53)
            self.assertEqual(result["epochsWithoutTiming"], 13)
            for name in ("trainingCacheIncluded", "crossHost", "verifiedLosses", "durableBackup"):
                self.assertFalse(result[name])
            self.assertEqual(result["scoredPeople"], 0)
            for private in [str(f.root), f.partial.name, "fold-1", "block-11", "checkpointEpochs",
                            sha256(f.partial.read_bytes()).hexdigest()]:
                self.assertNotIn(private, json.dumps(result))

    def test_progress_link_checks_the_entire_report_not_just_the_totals(self):
        with fixture() as f:
            report = drill.progress.inspect(f.cache, f.root)
            output = drill.drill(f.cache, f.root, f.scratch)
            self.assertEqual(output["schema"], "cerebro-eeg-rebuild-restore-v2")
            raw = drill.progress.encode(report)
            self.assertEqual(output["progressFileSha256"], sha256(raw).hexdigest())
            self.assertNotEqual(output["progressFileSha256"], sha256(raw.rstrip()).hexdigest())
            report["folds"][0]["timing"]["summedBlockMillis"] += 1
            self.assertNotEqual(output["progressFileSha256"], sha256(drill.progress.encode(report)).hexdigest())
            costs = output["elapsedMicros"]
            self.assertGreater(costs["total"], 0)
            self.assertTrue(all(type(value) is int and value >= 0 for value in costs.values()))
            self.assertEqual(sum(value for key, value in costs.items() if key != "total"), costs["total"])

    def test_sealed_snapshot_rejects_changed_content_or_manifest(self):
        with fixture() as f:
            entries, _ = drill.index(f.root, LOCK)
            path = f.scratch/"readback"
            key, nonce = drill.seal(f.root, entries, path)
            before = path.read_bytes()
            target = f.scratch/"out"
            self.assertNotIn(f.partial.read_bytes(), before)
            with self.assertRaises(InvalidTag):
                drill.recover(path, key, nonce, dict(reversed(list(entries.items()))), target)
            path.write_bytes(before[:-1]+bytes([before[-1] ^ 1]))
            with self.assertRaises(InvalidTag):
                drill.recover(path, key, nonce, entries, target)
            path.write_bytes(before[:-1])
            with self.assertRaises(ValueError):
                drill.recover(path, key, nonce, entries, target)
            self.assertFalse(target.exists())

    def test_exclusive_read_and_unsafe_paths(self):
        with fixture() as f:
            for directory in (f.root, f.path, f.root/"fold-5"):
                with drill.files.lease(directory), self.assertRaises(BlockingIOError):
                    drill.drill(f.cache, f.root, f.scratch)
            with self.assertRaises(ValueError):
                drill.drill(f.cache, f.root, f.path)
            (f.scratch/".git").mkdir()
            with self.assertRaises(ValueError):
                drill.drill(f.cache, f.root, f.scratch)
            (f.scratch/".git").rmdir()
            os.link(f.partial, f.scratch/"other")
            with self.assertRaises(ValueError):
                drill.drill(f.cache, f.root, f.scratch)

    def test_budget_permissions_and_unexpected_entries(self):
        with fixture() as f:
            with patch.object(drill, "CAP", 8), self.assertRaises(ValueError):
                drill.index(f.root, LOCK)
            f.partial.chmod(0o644)
            with self.assertRaises(ValueError):
                drill.index(f.root, LOCK)
            f.partial.chmod(0o600)
            (f.root/"fold-5"/"extra").write_bytes(b"extra")
            with self.assertRaises(ValueError):
                drill.index(f.root, LOCK)

    def test_source_changes_abort_without_overwriting(self):
        with fixture() as f:
            entries, _ = drill.index(f.root, LOCK)
            with self.assertRaises(ValueError):
                drill.compare(entries, entries)
            f.partial.write_bytes(f.partial.read_bytes()+b"x")
            with self.assertRaises(ValueError):
                drill.seal(f.root, entries, f.scratch/"changed")
            self.assertFalse(list(f.scratch.iterdir()))

    def test_copy_change_after_inspection_detected_and_removed(self):
        with fixture() as f:
            real = drill.progress.inspect

            def changed(cache, copy):
                v = real(cache, copy)
                dest = copy/f.partial.relative_to(f.root)
                dest.write_bytes(dest.read_bytes())
                return v

            with patch.object(drill.progress, "inspect", side_effect=changed), self.assertRaises(ValueError):
                drill.drill(f.cache, f.root, f.scratch)
            self.assertFalse(list(f.scratch.iterdir()))

    def test_recovery_into_existing_folder_or_mismatched_state_is_rejected(self):
        with fixture() as f:
            entries, _ = drill.index(f.root, LOCK)
            path = f.scratch/"snapshot"
            key, nonce = drill.seal(f.root, entries, path)
            with self.assertRaises(FileExistsError):
                drill.recover(path, key, nonce, entries, f.root)
            with patch.object(drill.progress, "inspect", return_value={}), self.assertRaises(ValueError):
                drill.drill(f.cache, f.root, f.scratch)
            self.assertEqual(list(f.scratch.iterdir()), [path])


if __name__ == "__main__":
    unittest.main()
