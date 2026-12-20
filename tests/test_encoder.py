"""Generated trials only. Training checks run when the optional CPU stack is present."""
import importlib.util
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))


@unittest.skipUnless(importlib.util.find_spec("torch"), "Optional PyTorch not installed")
class Encoder(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        global enc, torch
        import eeg_encoder as enc
        import torch
        torch.set_num_threads(1)

    def test_isolated_windows_and_rate(self):
        rng = np.random.default_rng(919)
        for n in (320, 500, 1024):
            x = rng.normal(size=(10, n))
            z = enc.preprocess(x)
            self.assertEqual(z.shape, (10, 320))
            np.testing.assert_allclose(enc.preprocess(x*100 + rng.normal(size=n)), z, atol=1e-5)
        with self.assertRaises(ValueError):
            enc.preprocess(np.zeros((10, 320)))

    def test_validation_never_updates_parameters(self):
        ids = torch.arange(10).repeat_interleave(3)
        a, b, w = enc.split(ids, 0)
        self.assertFalse(set(ids[a].tolist()) & set(ids[b].tolist()))
        self.assertAlmostEqual(w.sum().item(), 1.)
        x = torch.randn(30, 1, 10, 320)
        y = (torch.arange(30) % 2).float()
        state, _, _ = enc.fit(x, y, ids, 6100, epochs=1)
        x[b] *= 50
        y[b] = 1-y[b]
        other, _, _ = enc.fit(x, y, ids, 6100, epochs=1)
        self.assertEqual(enc.digest_state(state), enc.digest_state(other))
        with TemporaryDirectory() as folder:
            path = enc.checkpoint(Path(folder), "post", 6100)
            meta = dict(seed=6100, window="post", identity=enc.identity(), digest=enc.digest_state(state))
            enc.write(path, state, meta)
            restored, _ = enc.restore(path)
            self.assertEqual(len(enc.probabilities(restored, x)), len(y))
            path.unlink()
            enc.write(path, state, dict(meta, digest="0"*64))
            with self.assertRaisesRegex(ValueError, "drift"):
                enc.restore(path)

    def test_epoch_restart_matches_frozen_cpu_training(self):
        import eeg_encoder_resume as resume
        torch.manual_seed(1142)
        x = torch.randn(120, 1, 10, 320)
        ids = torch.arange(10).repeat_interleave(12)
        y = torch.randint(2, size=(120,)).float()
        ref, epoch, best = enc.fit(x, y, ids, 6126, epochs=4)
        with TemporaryDirectory() as folder:
            path = Path(folder)/"interrupted.npz"

            def interrupted(*args):
                resume.save(*args)
                if args[2] == 2:
                    raise InterruptedError

            with self.assertRaises(InterruptedError):
                resume.fit(x, y, ids, 6126, "pre", path, epochs=4, writer=interrupted)
            with self.assertRaisesRegex(ValueError, "drift"):
                resume.fit(x, y, ids, 6126, "post", path, epochs=4)
            torch.manual_seed(0)
            state, picked, score = resume.fit(x, y, ids, 6126, "pre", path, epochs=4)
            self.assertEqual((picked, score), (epoch, best))
            self.assertEqual(enc.digest_state(ref), enc.digest_state(state))
