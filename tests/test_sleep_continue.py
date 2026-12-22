"""Generated features and predictions only. Offline, no live source calls."""
from pathlib import Path
import sys
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_continue as runner
import sleep_batches as batches
import sleep_study as study


class SleepBlocks(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        (self.root/"index").write_bytes(b"generated")
        self.pairs = {i: {"PSG": ("", str(i))} for i in range(153)}
        self.enterContext(patch.object(runner.release, "inventory", return_value=self.pairs))
        self.download = self.enterContext(patch.object(runner.release, "fetch",
                                          side_effect=AssertionError("network")))

    def test_incomplete_inventory_does_not_load_training_stack(self):
        code = """import sys
from pathlib import Path
from unittest.mock import patch
import sleep_continue as s
with patch.object(s.release, "inventory", return_value={1: {"PSG": ("", "x")}}):
    assert s.run(Path(sys.argv[1]))["cachedNights"] == 0
assert not {"sleep_batches", "sleep_study", "sklearn", "torch"} & sys.modules.keys()
"""
        subprocess.run([sys.executable, "-c", code, str(self.root)], check=True,
                       cwd=Path(runner.__file__).parent)

    def test_default_offline_bounded_acquisition_and_incomplete_gate(self):
        def store(root, spec):
            runner.release.cache_path(root, spec).write_bytes(b"synthetic")
        with patch.object(runner.release, "process", side_effect=store) as process, \
                patch.object(batches, "files_and_lengths", side_effect=ValueError("digest")) as digest:
            self.assertEqual(runner.run(self.root, budget=600)["cachedNights"], 0)
            process.assert_not_called()
            first = runner.run(self.root, nights=4, workers=2, budget=10)
            self.assertEqual(first["cachedNights"], 4)
            self.assertFalse(first["featureDigestVerified"])
            self.assertIsNone(first["completePredictions"])
            self.assertEqual(first["newBatches"], 0)
            digest.assert_not_called()
            self.assertEqual(runner.run(self.root, nights=1)["cachedNights"], 5)
            with self.assertRaisesRegex(ValueError, "digest"):
                runner.run(self.root, nights=153)
            self.assertEqual(process.call_count, 153)
            self.download.assert_not_called()

    def test_resume_after_five_trees_matches_all_150_and_checks_completed_cache(self):
        rng = np.random.default_rng(851)
        train, labels, held = rng.normal(size=(200, 3)), np.tile(np.arange(5), 40), rng.normal(size=(15, 3))
        expected = study.predict(train, labels, held, None)
        files = [(None, f, len(held)) for f in range(5)]
        path = self.root/"example-0-eeg.pred"
        with patch.object(batches, "version", return_value="example"), \
             patch.object(batches, "design", return_value=(train, labels, held)):
            self.assertEqual(runner.train(self.root, files, 1, lambda: False), (0, 1))
            self.assertFalse(path.exists())
            self.assertTrue(path.with_suffix(".partial.npz").exists())
            self.assertEqual(runner.train(self.root, files, 50, lambda: True), (0, 0))
            self.assertEqual(runner.train(self.root, files, 29, lambda: False), (1, 29))
            self.assertFalse(path.with_suffix(".partial.npz").exists())
            np.testing.assert_array_equal(expected, study.predict(None, None, held, path))
            self.assertEqual(runner.train(self.root, files, 0, lambda: False), (1, 0))
            path.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                runner.train(self.root, files, 0, lambda: False)

    def test_parallel_reverse_matches_original_from_serial_partial(self):
        rng = np.random.default_rng(138)
        x = rng.normal(size=(1000, 12)).astype(np.float32)
        y = rng.permutation(np.tile(np.arange(5), 200))
        test = rng.normal(size=(210, 12)).astype(np.float32)
        files = [(None, f, len(test)) for f in range(5)]
        expected = study.probabilities(x, y, test)
        with patch.object(batches, "version", return_value="test"), \
             patch.object(batches, "design", return_value=(x, y, test)):
            self.assertEqual(runner.train(self.root, files, 1, lambda: False, reverse=True), (0, 1))
            path = self.root/"test-4-progress.partial.npz"
            self.assertTrue(path.exists())
            actual = batches.forest(x, y, test, path, "test-4-progress.pred", tree_workers=5)
            np.testing.assert_array_equal(expected, actual)
            self.assertEqual(runner.train(self.root, files, 1, lambda: False,
                                          reverse=True, tree_workers=5), (1, 1))
            cache = self.root/"test-4-progress.pred"
            np.testing.assert_array_equal(expected.argmax(axis=1), study.predict(None, None, test, cache))
        for options in (dict(tree_workers=6), dict(tree_workers=0), dict(reverse=1)):
            with self.assertRaises(ValueError):
                runner.run(self.root, **options)

    def test_stop_at_boundary_and_check_accumulator_before_resume(self):
        files = [(None, f, 15) for f in range(5)]
        train = np.random.default_rng(376).normal(size=(100, 2))
        with patch.object(batches, "version", return_value="example"), \
             patch.object(batches, "design", return_value=(train, np.tile(np.arange(5), 20), train[:15])):
            first = iter([False])
            self.assertEqual(runner.train(self.root, files, 30, lambda: next(first, True)), (0, 1))
            path = self.root/"example-0-eeg.partial.npz"
            with np.load(path, allow_pickle=False) as f:
                data = dict(f)
            data["total"][0, 1] += 1
            np.savez(path, **data)
            with self.assertRaisesRegex(ValueError, "drift"):
                runner.train(self.root, files, 1, lambda: False)

    def test_lock_invalid_arguments_missing_index_and_link(self):
        for kwargs in ({"nights": -1}, {"workers": 3}, {"seconds": 0}, {"budget": True}, {"budget": 601}):
            with self.assertRaises(ValueError):
                runner.run(self.root, **kwargs)
        with runner.lease(self.root), self.assertRaises(RuntimeError):
            runner.run(self.root)
        (self.root/"0.npz").symlink_to(self.root/"missing")
        with self.assertRaises(ValueError):
            runner.run(self.root)
        (self.root/"index").unlink()
        with self.assertRaises(ValueError):
            runner.run(self.root)
        self.download.assert_not_called()
