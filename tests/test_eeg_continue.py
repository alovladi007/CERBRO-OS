"""Exercise epoch accounting and checkpoint publication with generated arrays only."""
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_continue as blocks
from test_eeg_recovery import snapshot
from test_eeg_fit_audit import write


@unittest.skipUnless(os.name == "posix", "directory lock requires POSIX")
class Blocks(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.arrays = dict(pre=np.ones(5), post=np.zeros(5), y=np.ones(5), ids=np.arange(5))
        self.tags = blocks.recovery.tags(self.arrays)
        loader = patch.object(blocks.cache, "load", return_value=self.arrays)
        loader.start()
        self.addCleanup(loader.stop)
        self.folds = self.enterContext(patch.object(blocks.folds, "audit"))
        self.encoder = SimpleNamespace(
            torch=SimpleNamespace(from_numpy=lambda a: a), identity=blocks.fits.identity,
            checkpoint=lambda root, window, seed: root/f"{window}-{seed}.npz",
            setup=Mock(), digest_state=lambda state: "stub", network=Mock(),
            write=lambda path, state, meta: write(path.parent, meta["seed"], meta["window"], 68),
            restore=lambda path: (Mock(), {}))
        self.replay = SimpleNamespace(replay_one=Mock())
        self.resume = SimpleNamespace(fit=self.fit, save=self.save)
        self.enterContext(patch.dict(sys.modules, eeg_encoder=self.encoder, eeg_encoder_resume=self.resume,
                                     eeg_validation_replay=self.replay))

    @staticmethod
    def save(path, identity, epoch):
        path.write_bytes(snapshot(json.loads(identity), epoch))

    def fit(self, x, y, ids, seed, window, partial, *, writer):
        tag = dict(self.tags[window], seed=seed)
        start = blocks.recovery.partial(partial.read_bytes(), tag)[0] if partial.exists() else 0
        for epoch in range(start+1, 41):
            writer(partial, json.dumps(tag, sort_keys=True), epoch)
        return {}, 2, .62

    def stage(self, seed, window, epoch):
        path = self.root/f"{window}-{seed}.epoch.npz"
        path.write_bytes(snapshot(dict(self.tags[window], seed=seed), epoch))
        return path

    def test_exclusive_lock_released_even_on_exception(self):
        with self.assertRaisesRegex(RuntimeError, "Another training block"):
            with blocks.lease(self.root):
                blocks.execute(None, self.root, 1)
        self.folds.assert_not_called()
        with blocks.lease(self.root):
            self.assertEqual(list(self.root.iterdir()), [])

    def test_inventory_only_and_invalid_budgets(self):
        for n in (-1, 4001, True, 1.5):
            with self.assertRaisesRegex(ValueError, "epochs"):
                blocks.execute(None, self.root, n)
        self.folds.assert_not_called()
        report = blocks.execute(None, self.root)
        self.assertEqual(report["remainingEpochs"], 4000)
        self.folds.assert_called_once()
        self.assertEqual(list(self.root.iterdir()), [])
        self.encoder.setup.assert_not_called()

    def test_priority_and_inventory_drift(self):
        write(self.root, 6104, "pre", 1)
        self.stage(6103, "pre", 5)
        self.stage(6119, "post", 31)
        report = blocks.fits.audit(self.root)
        jobs = blocks.pending(self.root, self.arrays, report)
        self.assertEqual([j[2:4] for j in jobs[:5]],
                         [(6119,"post"), (6103,"pre"), (6104,"post"), (6100,"pre"), (6100,"post")])
        write(self.root, 6104, "post", 2)
        with self.assertRaisesRegex(ValueError, "Inventory changed"):
            blocks.pending(self.root, self.arrays, report)

    def test_pause_then_resume_across_a_fit_boundary(self):
        path = self.stage(6100, "pre", 37)
        first = blocks.execute(None, self.root, 2)
        self.assertEqual((first["savedEpochs"], first["remainingEpochs"]), (39, 3961))
        self.replay.replay_one.assert_not_called()
        second = blocks.execute(None, self.root, 3)
        self.assertEqual(second["completed"]["verified"], dict(pre=1, post=0))
        self.assertEqual((second["savedEpochs"], second["remainingEpochs"]), (2, 3958))
        self.assertEqual(self.replay.replay_one.call_count, 2)
        self.assertFalse(path.exists())
        self.assertTrue((self.root/"post-6100.epoch.npz").is_file())
        self.assertNotIn(str(self.root), json.dumps(second))

    def test_replay_failure_retains_saved_state_and_retry_costs_no_epoch(self):
        saved = self.stage(6100, "pre", 39)
        self.replay.replay_one.side_effect = [0, ValueError("loss mismatch")]
        with self.assertRaisesRegex(ValueError, "loss mismatch"):
            blocks.execute(None, self.root, 1)
        self.assertEqual(list(self.root.iterdir()), [saved])
        self.assertEqual(blocks.execute(None, self.root)["savedEpochs"], 40)
        self.replay.replay_one.side_effect = None
        report = blocks.execute(None, self.root, 1)
        self.assertEqual((report["savedEpochs"], report["remainingEpochs"]), (1, 3959))
        self.assertFalse(saved.exists())

    def test_stop_on_corruption_or_changed_configuration(self):
        path = self.stage(6100, "pre", 39)
        self.encoder.identity = lambda: {}
        with self.assertRaisesRegex(ValueError, "configuration changed"):
            blocks.execute(None, self.root, 1)
        self.encoder.identity = blocks.fits.identity
        self.resume.save = lambda *args: None
        with self.assertRaisesRegex(ValueError, "short run"):
            blocks.execute(None, self.root, 1)
        self.assertEqual(list(self.root.iterdir()), [path])
        self.replay.replay_one.assert_not_called()

    def test_reject_wrong_epoch_or_seed_before_write(self):
        for epoch, seed in [(2, 6100), (1, 6101)]:
            def invalid(x, y, ids, number, window, path, *, writer):
                writer(path, json.dumps(dict(self.tags[window], seed=seed)), epoch)
            self.resume.fit = invalid
            with self.assertRaises(ValueError):
                blocks.execute(None, self.root, 1)
            self.assertEqual(list(self.root.iterdir()), [])

    def test_priority_does_not_override_partial_or_split_a_pair(self):
        self.assertEqual(blocks.fold_order([3, 4]), [3, 4, 1, 2, 5])
        for priority in [[3, 3], [True], [0], [6]]:
            with self.assertRaises(ValueError):
                blocks.execute(None, self.root, 1, priority=priority)
        for seconds in [0, -1, True, 1.5]:
            with self.assertRaises(ValueError):
                blocks.execute(None, self.root, 1, seconds=seconds)
        self.folds.assert_not_called()
        self.stage(6148, "post", 39)
        write(self.root, 6101, "post", 3)
        jobs = blocks.pending(self.root, self.arrays, blocks.fits.audit(self.root), [3, 4])
        self.assertEqual([j[2:4] for j in jobs[:4]],
                         [(6148,"post"), (6101,"pre"), (6120,"pre"), (6120,"post")])

    def test_wall_budget_pauses_at_saved_epoch_boundary(self):
        with patch.object(blocks, "monotonic", side_effect=[10, 11, 12, 15]):
            report = blocks.execute(None, self.root, 100, priority=[4], seconds=5)
        self.assertEqual(report["savedEpochs"], 2)
        self.assertTrue((self.root/"pre-6130.epoch.npz").is_file())
        with patch.object(blocks, "monotonic", side_effect=[20, 29]):
            unchanged = blocks.execute(None, self.root, 10, seconds=5)
        self.assertEqual(report, unchanged)
        self.replay.replay_one.assert_not_called()

    def test_bad_fold_stops_before_any_model_is_loaded(self):
        self.folds.side_effect = ValueError("fold mismatch")
        with self.assertRaisesRegex(ValueError, "fold mismatch"):
            blocks.execute(None, self.root, 8)
        self.encoder.setup.assert_not_called()
        self.assertEqual(list(self.root.iterdir()), [])


class CpuIntegration(unittest.TestCase):
    def test_two_blocks_match_one_continuous_block(self):
        import importlib.util
        if importlib.util.find_spec("torch") is None:
            self.skipTest("Optional PyTorch not installed")
        import torch
        if str(torch.__version__) != blocks.fits.identity()["torch"]:
            self.skipTest("Needs the pinned CPU build")
        import eeg_encoder as enc
        import eeg_encoder_resume as resume
        import eeg_validation_replay as replay
        torch.set_num_threads(1)
        rng = np.random.default_rng(518)
        # 48 training groups x 45 trials gives 34 batches at the frozen batch size.
        x = rng.standard_normal((2700, 1, 10, 320), dtype=np.float32)
        arrays = dict(pre=x, post=x, y=np.arange(2700, dtype=np.float32) % 2,
                      ids=np.arange(60, dtype=np.int64).repeat(45))
        tag = dict(blocks.recovery.tags(arrays)["pre"], seed=6100)

        def run(budgets):
            with TemporaryDirectory() as tmp:
                root = Path(tmp)
                for budget in budgets:
                    jobs = blocks.pending(root, arrays, blocks.fits.audit(root))
                    self.assertEqual(blocks.train_block(root, arrays, jobs, budget,
                                                        enc, resume, replay), budget)
                    torch.manual_seed(77)
                path = root/"pre-6100.epoch.npz"
                return blocks.recovery.partial(path.read_bytes(), tag)

        continuous = run([2])
        self.assertEqual(continuous[0], 2)
        self.assertEqual(continuous, run([1, 1]))
