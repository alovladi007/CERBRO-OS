"""Generated metadata and tiny synthetic archives only. No training or private caches."""
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT/"scripts"), str(ROOT/"tests")]
import eeg_continue as blocks
import eeg_development_progress as progress
import eeg_recovery as recovery
from test_eeg_fit_audit import write
from test_eeg_recovery import snapshot

LOCK = json.JSONDecoder().raw_decode(
    (ROOT/"web/lib/encoder-cohort-lock.mjs").read_text().split("export const developmentLock = ", 1)[1])[0]


def point(n, saved=0):
    return dict(fits=n, pairs=n//2, completedEpochs=n*40+saved, checkpointEpochs=saved,
                missingFits=20-n-int(saved>0))


def receipt(a, b, fold=1):
    return dict(prior=a, current=b, newEpochs=b["completedEpochs"]-a["completedEpochs"],
                complete=b == progress.join.FINAL, fold=fold, elapsedMillis=300,
                processCpuMillis=100, peakKiB=128)


def details(fold, fits, saved=0, rows=None):
    order = progress.slots(fold)
    return progress.describe(fold, set(order[:fits]), {order[fits]:saved} if saved else {}, rows or [])


class Progress(unittest.TestCase):
    def test_exact_plan_loader_and_driver_pins(self):
        stamp = SimpleNamespace(version_info=(3, 12, 16), version="3.12.16 fixture")
        with patch.object(progress.rehearsal, "sys", stamp), \
                patch.object(progress.rehearsal, "version", side_effect=LOCK["versions"].__getitem__):
            lock, inspector = progress.binding()
            self.assertEqual(lock, LOCK)
            self.assertEqual(inspector, sha256((ROOT/"scripts/eeg_development_progress.py").read_bytes()).hexdigest())
            for name in ("JOIN", "DRIVER"):
                with patch.object(progress, name, "0"*64), self.assertRaises(ValueError):
                    progress.binding()
            with patch.object(progress.rehearsal, "IMPLEMENTATION", "0"*64), self.assertRaises(ValueError):
                progress.binding()
            stamp.version = "3.12.15 fixture"
            with self.assertRaisesRegex(ValueError, "Runtime"):
                progress.binding()

    def test_all_public_indices_and_explicit_checkpoint(self):
        all_slots = [p for f in range(1, 6) for p in details(f, 0)["missing"]]
        self.assertEqual(len(set(all_slots)), 100)
        self.assertEqual(all_slots, [f"{k}-{n}" for n in range(6100, 6150) for k in ("pre", "post")])
        row = details(3, 3, 18)
        self.assertEqual(row["checkpoint"], "post-6121")
        self.assertEqual(row["missing"][0:2], ["pre-6122", "post-6122"])
        self.assertEqual(row["timing"]["epochsWithoutTiming"], 138)
        self.assertIsNone(row["timing"]["recordedCpuMillis"])
        for finished, partial in [({"post-6100"}, {}), ({"pre-6110"}, {}), ({"pre-6100"}, {"pre-6100":40}),
                                  (set(), {"pre-6100":17, "post-6100":9}), (set(), {"pre-6100":0}),
                                  (set(), {"pre-6100":True}), (set(), {"pre-6100":41})]:
            with self.assertRaises(ValueError):
                progress.describe(1, finished, partial, [])

    def test_4000_epochs_can_still_need_finalization_and_receipts(self):
        done = [details(i, 20, rows=[receipt(point(0), point(20), i)]) for i in range(1, 6)]
        def total(row):
            return progress.report(done[:4]+[row], LOCK, "0"*64)["totals"]
        last = details(5, 19, 40, [receipt(point(0), point(19, 40), 5)])
        result = total(last)
        self.assertEqual(result["remainingEpochs"], 0)
        self.assertEqual(result["awaitingFinalization"], 1)
        self.assertEqual((result["pre"], result["post"], result["pairs"]), (50, 49, 49))
        self.assertEqual((result["fits"], result["remainingFits"], result["missingFits"]), (99, 1, 0))
        self.assertFalse(result["candidateForJoin"])
        self.assertFalse(total(details(5, 20))["candidateForJoin"])
        self.assertTrue(total(done[-1])["candidateForJoin"])
        with self.assertRaises(ValueError):
            progress.report(done[:4]+[done[0]], LOCK, "0"*64)

    def test_untimed_positions_are_never_imputed(self):
        rows = [receipt(point(0, 11), point(1, 12)), receipt(point(1, 16), point(2, 8))]
        t = progress.timing(rows, 1, point(2, 15))
        self.assertEqual((t["epochsWithTiming"], t["epochsWithoutTiming"], t["tailGapEpochs"]), (73, 22, 7))
        self.assertEqual((t["recordedCpuMillis"], t["summedBlockMillis"], t["largestRecordedProcessKiB"]),
                         (200, 600, 128))
        rows.append(receipt(point(2, 15), point(20)))
        final = progress.timing(rows, 1, point(20))
        for key, value in progress.join.timings(rows, 1).items():
            self.assertEqual(final[key], value)
        self.assertTrue(final["finalReceipt"])
        self.assertEqual(final["tailGapEpochs"], 0)

    def test_same_epoch_gap_is_different_from_recorded_finalization(self):
        first = receipt(point(0), point(19, 40))
        state = progress.timing([first], 1, point(20))
        self.assertEqual(state["sameEpochGaps"], 1)
        self.assertEqual(state["epochsWithoutTiming"], 0)
        self.assertFalse(state["finalReceipt"])
        # An unrecorded transition cannot be repaired with an invented receipt.
        rows = [first, receipt(point(20), point(20))]
        self.assertEqual(progress.timing(rows, 1, point(20))["sameEpochGaps"], 1)
        with self.assertRaises(ValueError):
            progress.join.timings(rows, 1)
        clean = progress.timing([first, receipt(point(19, 40), point(20))], 1, point(20))
        self.assertEqual(clean["sameEpochGaps"], 0)
        self.assertTrue(clean["finalReceipt"])

    def test_reject_contradictory_or_malformed_history(self):
        first = receipt(point(0), point(1, 4))
        for rows in [[first, first], [receipt(point(3), point(4))], [dict(first, fold=True)],
                     [dict(first, elapsedMillis=False)], [dict(first, complete=0)],
                     [dict(first, newEpochs=45)], [dict(first, peakKiB=0)], [dict(first, extra=0)],
                     [dict(first, current=dict(point(1, 4), pairs=1))],
                     [receipt(point(1), point(0, 40))]]:
            with self.assertRaises(ValueError):
                progress.timing(rows, 1, point(2))

    def test_writer_held_changes_and_bad_layout_block_inspection(self):
        with generated() as tmp, patch.object(progress, "binding", return_value=(LOCK, "1"*64)):
            path = tmp.root/"fold-1"/"checkpoints"
            with blocks.lease(path), patch.object(progress, "inventory") as audit:
                with self.assertRaisesRegex(RuntimeError, "holds"):
                    progress.inspect(tmp.cache, tmp.root)
                audit.assert_not_called()
            def interfere(*args):
                save(tmp.root/"fold-1"/"block-1111111111111111111.json", receipt(point(0), point(0)))
                return []
            with patch.object(progress, "inventory", side_effect=interfere), self.assertRaisesRegex(ValueError, "Changed"):
                progress.inspect(tmp.cache, tmp.root)
            for name in ("pre-6110.npz", "inventory-unused.json", "leftover.tmp"):
                path.joinpath(name).touch(mode=0o600)
                with self.assertRaises(ValueError):
                    progress.inspect(tmp.cache, tmp.root)
                path.joinpath(name).unlink()
            os.link(tmp.cache, path/"pre-6100.npz")
            with self.assertRaisesRegex(ValueError, "Unsafe file"):
                progress.inspect(tmp.cache, tmp.root)

    def test_reject_duplicate_keys_wrong_binding_and_unexpected_files(self):
        with generated() as tmp:
            path = tmp.root/"fold-2"/"binding.json"
            original = path.read_text()
            path.write_text(original.replace('"fold": 2,', '"fold": 1,\n  "fold": 2,'))
            with self.assertRaisesRegex(ValueError, "noncanonical"):
                progress.manifest(tmp.root, LOCK)
            save(path, dict(LOCK, fold=True))
            with self.assertRaisesRegex(ValueError, "binding"):
                progress.manifest(tmp.root, LOCK)
            path.write_text(original)
            (tmp.root/"old-run").mkdir()
            with self.assertRaisesRegex(ValueError, "Five folds"):
                progress.manifest(tmp.root, LOCK)

    def test_read_only_path_uses_real_tensor_checks_on_tiny_generated_files(self):
        ids = np.repeat(np.arange(60), [44]*8+[45]*52)
        a = dict(pre=np.zeros(10), post=np.ones(10), ids=ids, y=np.arange(2692)%2)
        with generated() as tmp, patch.object(progress, "binding", return_value=(LOCK, "a"*64)), \
                patch.object(recovery.cache, "load", return_value=a):
            ckpt = tmp.root/"fold-1"/"checkpoints"
            fit = write(ckpt, 6100, "pre", 68)  # selected epoch 2 × 34 training batches
            fit.chmod(0o600)
            tag = dict(recovery.tags(a)["post"], seed=6100)
            part = ckpt/"post-6100.epoch.npz"
            part.write_bytes(snapshot(tag, 13))
            part.chmod(0o600)
            save(ckpt.parent/"block-1111111111111111111.json", receipt(point(0), point(1)))
            def files():
                return {p: p.read_bytes() for p in tmp.root.rglob("*") if p.is_file()}
            before = files()
            result = progress.inspect(tmp.cache, tmp.root)
            wire = progress.encode(result)
            self.assertEqual(before, files())
            self.assertEqual(result["folds"][0]["timing"]["tailGapEpochs"], 13)
            self.assertEqual(result["totals"]["finalizedEpochs"], 40)
            self.assertEqual((result["totals"]["pre"], result["totals"]["post"]), (1, 0))
            self.assertEqual(result["totals"]["remainingEpochs"], 3947)
            self.assertEqual(json.loads(wire)["sha256"], sha256(progress.compact(result)).hexdigest())
            self.assertLess(len(wire), 16384)
            self.assertNotRegex(wire.decode(), r"validation|loss|\.npz|\.json|fileSha256|1111111111111111111")
            self.assertNotIn(str(tmp.root), wire.decode())
            part.write_bytes(snapshot(dict(tag, seed=6101), 13))
            with self.assertRaises(ValueError):
                progress.inspect(tmp.cache, tmp.root)
            part.unlink()
            write(ckpt, 6100, "pre", 67)
            with self.assertRaisesRegex(ValueError, "epoch disagree"):
                progress.inspect(tmp.cache, tmp.root)
            write(ckpt, 6100, "pre", 68, corrupt=True)
            with self.assertRaisesRegex(ValueError, "content changed"):
                progress.inspect(tmp.cache, tmp.root)


def save(path, data):
    path.write_text(json.dumps(data, sort_keys=True, indent=2) + "\n")
    path.chmod(0o600)


class generated(TemporaryDirectory):
    """Every writable test path belongs to this disposable generated fixture."""
    def __enter__(self):
        base = Path(super().__enter__()).resolve()
        self.root = base/"generated"
        self.root.mkdir(mode=0o700)
        self.cache = base/"toy"
        self.cache.touch(mode=0o600)
        self.cache.write_bytes(b"mock cache")
        for i in range(1, 6):
            folder = self.root/f"fold-{i}"
            folder.mkdir(mode=0o700)
            (folder/"checkpoints").mkdir(mode=0o700)
            save(folder/"binding.json", dict(LOCK, fold=i))
        return self


if __name__ == "__main__":
    unittest.main()
