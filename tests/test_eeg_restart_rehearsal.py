"""Only generated windows and disposable files. Never open a development cache in CI."""
import importlib.util
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_restart_rehearsal as study


class Restart(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))

    def test_retention_observes_an_atomic_update_without_modifying_the_writer(self):
        folder = self.root / "restart"
        folder.mkdir()
        current = folder / study.PARTIAL
        current.write_bytes(b"first")
        os.link(current, self.root / "paused.npz")
        self.assertFalse(study.observe(self.root))
        replacement = folder / "new"
        replacement.write_bytes(b"second")
        os.replace(replacement, current)
        self.assertTrue(study.observe(self.root))
        replacement.write_bytes(b"later")
        os.replace(replacement, current)
        self.assertEqual((self.root / "observed.npz").read_bytes(), b"second")
        self.assertEqual((self.root / "paused.npz").read_bytes(), b"first")
        self.assertEqual(current.read_bytes(), b"later")

    def test_source_lock_private_paths_and_no_overwrites(self):
        with patch.object(study, "IMPLEMENTATION", "0"*64):
            with self.assertRaisesRegex(ValueError, "source changed"):
                study.plan()
        file = self.root / "plan.json"
        study.write_new(file, {"n": 0})
        with self.assertRaises(FileExistsError):
            study.write_new(file, {"n": 1})
        file.chmod(0o600)
        self.assertEqual(study.read_report(file), {"n": 0})
        link = self.root / "link"
        link.symlink_to(file)
        with self.assertRaises(ValueError):
            study.read_report(link)
        file.chmod(0o644)
        with self.assertRaises(ValueError):
            study.read_report(file)

    def test_supervision_uses_a_fresh_interpreter_and_an_allowlisted_environment(self):
        popen = study.subprocess.Popen
        probe = """import os,sys,json
assert sys.flags.isolated and sys.dont_write_bytecode
assert os.environ.get('OMP_NUM_THREADS') == '1' and 'UNRELATED' not in os.environ
print(json.dumps(dict(result={},cpuMillis=1,peakKiB=10)))
"""
        def generated_child(args, **kwargs):
            return popen([sys.executable, "-I", "-B", "-c", probe], **kwargs)

        with patch.dict(os.environ, {"UNRELATED": "test-only"}), \
                patch.object(study.subprocess, "Popen", side_effect=generated_child):
            row, _ = study.supervise("continuous", self.root / "unused", self.root)
        self.assertGreater(study.timing(row, "continuous")["wallMillis"], 0)
        row["timing"]["unwanted"] = "not public"
        with self.assertRaises(ValueError):
            study.timing(row, "continuous")

    def test_frozen_group_counts_and_assignment(self):
        # First fold has ten 45-trial and two 44-trial people.
        counts = np.full(60, 45)
        counts[[0, 5, 1, 2, 3, 4, 6, 7]] = 44
        ids = np.repeat(np.arange(60), counts)
        labels = np.concatenate([np.arange(n) % 2 for n in counts])
        positions = np.flatnonzero((ids % 5 == 0) & (labels == 0))
        labels[positions[:271-int(labels[ids % 5 == 0].sum())]] = 1
        study.split_check({"ids": ids, "y": labels})
        labels[positions[-1]] = 1
        with self.assertRaisesRegex(ValueError, "split"):
            study.split_check({"ids": ids, "y": labels})

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Pinned CPU encoder required")
    def test_generated_restart_exact_match_and_two_validation_readers(self):
        import torch
        import eeg_encoder as enc
        import eeg_encoder_resume as resume
        import eeg_training_cache as cache

        torch.set_num_threads(1)
        torch.use_deterministic_algorithms(True)
        rng = np.random.default_rng(9341)
        x = rng.standard_normal((120, 1, 10, 320), dtype=np.float32)
        arrays = {"pre": x, "post": x, "ids": np.arange(60).repeat(2), "y": np.tile([0, 1], 60).astype("<f4")}
        left, right = self.root / "continuous", self.root / "restart"
        left.mkdir(mode=0o700)
        right.mkdir(mode=0o700)
        partial = right / study.PARTIAL
        with patch.object(study, "EPOCHS", 3):
            study.write_baseline(left, arrays, enc)

        def stop(*args):
            resume.save(*args)
            raise InterruptedError

        data = tuple(torch.from_numpy(arrays[k]) for k in ("pre", "y", "ids"))
        with self.assertRaises(InterruptedError):
            resume.fit(*data, study.SEED, study.WINDOW, partial, epochs=3, writer=stop)
        torch.manual_seed(109)
        state, epoch, loss = resume.fit(*data, study.SEED, study.WINDOW, partial, epochs=3)
        meta = dict(identity=enc.identity(), window=study.WINDOW, seed=study.SEED,
                    epoch=epoch, validation=loss, digest=enc.digest_state(state))
        final = right / study.NAME
        enc.write(final, state, meta)
        result = study.compare_fits(left, right)
        self.assertEqual(result["lossHex"], loss.hex())
        with patch.object(cache, "load", return_value=arrays):
            errors = study.validate(right, None)
            self.assertLessEqual(errors["numpyError"], 1e-6)
            self.assertLessEqual(errors["torchError"], 1e-12)
        for key, change in [("epoch", epoch % 3 + 1), ("validation", float(np.nextafter(loss, np.inf)))]:
            final.unlink()
            enc.write(final, state, {**meta, key: change})
            with self.assertRaisesRegex(ValueError, "mismatch"):
                study.compare_fits(left, right)
        final.unlink()
        state["14.bias"][0] += 1
        enc.write(final, state, {**meta, "digest": enc.digest_state(state)})
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            study.compare_fits(left, right)


if __name__ == "__main__":
    unittest.main()
