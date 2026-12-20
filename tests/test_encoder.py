"""Generated trials only. Training checks run when the optional CPU stack is present."""
import importlib.util
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))


@unittest.skipUnless(importlib.util.find_spec("torch"), "Optional PyTorch not installed")
class Encoder(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        global enc, torch, replay, score
        import eeg_validation_replay as replay
        import eeg_encoder_score as score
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

    def test_person_weight_and_extreme_logits(self):
        logits = np.array([1000., 1000., -1000.])
        self.assertEqual(replay.person_loss(logits, np.ones(3), np.array([0, 0, 1])), 500.)
        with self.assertRaises(ValueError):
            replay.person_loss(logits, np.ones(2), np.array([0, 0, 1]))

    def test_unequal_groups_and_wrong_metadata(self):
        rng = np.random.default_rng(742)
        ids = np.repeat(np.arange(60), 1 + np.arange(60) % 4)
        x = rng.standard_normal((len(ids), 1, 10, 320), dtype=np.float32)
        y = rng.integers(0, 2, len(ids)).astype(np.float32)
        arrays = dict(pre=x, y=y, ids=ids)
        state, epoch, loss = enc.fit(*map(torch.from_numpy, (x, y, ids)), 6137, epochs=2)
        meta = dict(seed=6137, window="pre", validation=loss, epoch=epoch)
        net = enc.network()
        net.load_state_dict({k:torch.from_numpy(v) for k,v in state.items()})
        self.assertLessEqual(replay.replay_one(net, meta, arrays), replay.TOLERANCE)
        x[ids % 5 != 3] = np.nan
        self.assertLessEqual(replay.replay_one(net, meta, arrays), replay.TOLERANCE)
        with self.assertRaisesRegex(ValueError, "counts"):
            replay.replay_one(net, dict(meta, epoch=epoch+1), arrays)
        with self.assertRaisesRegex(ValueError, "loss mismatch"):
            replay.replay_one(net, dict(meta, validation=loss+.001), arrays)

    def test_partial_set_stops_before_inputs(self):
        with TemporaryDirectory() as folder, patch.object(replay.cache, "load") as load:
            with self.assertRaisesRegex(ValueError, "100 fits"):
                score.analyze(None, None, None, Path(folder), None, None, None)
            load.assert_not_called()

    def test_ensemble_order_threshold_and_pairing(self):
        groups = [[dict(label=-1), dict(label=1)], [dict(label=1), dict(label=-1)]]
        pre = np.full((50, 4), .5)
        post = np.tile([.1, .9, .9, .1], (50, 1))
        post[3::10] = 1 - post[3::10]
        spatial = np.array([[[0, 1], [0, 1]], [[1, 0], [1, 0]]])
        result = score.summarize(groups, dict(pre=pre, post=post), spatial)
        self.assertEqual(result["starts"]["post"], [1.]*3+[0.]+[1.]*6)
        self.assertEqual(result["models"]["pre"]["confusion"], [[0, 2], [0, 2]])
        for key in ("post-pre", "post-spatial"):
            self.assertEqual(result["differences"][key], dict(change=.5, bootstrap95=[.5, .5]))

    def test_numpy_forward_matches_cpu_and_frozen_statistics(self):
        import eeg_numpy_replay as independent
        torch.manual_seed(84)
        model = enc.network()
        x = torch.randn(7, 1, 10, 320)
        with torch.no_grad():
            model(x)
            model.eval()
            reference = model(x).flatten().numpy()
        state = {k:v.numpy().astype(float) for k,v in model.state_dict().items()}
        np.testing.assert_allclose(independent.logits(x.numpy(), state), reference, atol=1e-6, rtol=0)

    def test_stream_preserves_cross_person_batches_and_predictions(self):
        rng = np.random.default_rng(834)
        groups = [[dict(label=1 if j % 2 else -1, pre=j, post=j+1, spatial=np.eye(2),
                        before=rng.standard_normal((10, 320), dtype=np.float32),
                        after=rng.standard_normal((10, 320), dtype=np.float32))
                   for j in range(n)] for n in [17, 115, 125]]
        reference = [[{k:r[k] for k in ("label", "pre", "post", "spatial")} for r in g] for g in groups]
        batches = score.aligned_batches(iter(groups), reference)
        self.assertEqual([len(b) for b in batches], [128, 128, 1])
        torch.manual_seed(834)
        models = {k: [(enc.network(), {}) for _ in range(2)] for k in enc.WINDOWS}
        streamed = score.predict(iter(groups), reference, models)
        for key, field in (("pre", "before"), ("post", "after")):
            x = torch.from_numpy(np.stack([r[field] for g in groups for r in g])[:, None])
            expected = np.stack([enc.probabilities(net, x).numpy() for net, _ in models[key]])
            np.testing.assert_array_equal(streamed[key], expected)
        with self.assertRaisesRegex(ValueError, "50 fits"):
            score.summarize(reference, streamed, None)

    def test_reject_changed_grouping_labels_and_negative_control(self):
        a = dict(label=-1, pre=2, post=4, spatial=3)
        b = dict(label=1, pre=7, post=6, spatial=9)
        ref = [[a], [b, a]]
        for groups in ([[a, b], [a]], [[a]], [[a], [b, a], [a]],
                       [[dict(a, pre=10)], [b, a]], [[a], [a, b]], [[dict(a, label=1)], [b, a]]):
            with self.assertRaises(ValueError):
                list(score.aligned_batches(iter(groups), ref))

    def test_cho_stream_applies_frozen_bilateral_minimum(self):
        groups = [[dict(label=-1)]*n + [dict(label=1)]*m for n,m in [(19,21),(20,20),(21,19),(23,20)]]
        with patch.object(score.cho.cho_fetch, "manifest", return_value=dict.fromkeys(range(4))), \
             patch.object(score.cho.cho_fetch, "read_cache", side_effect=range(4)), \
             patch.object(score.cho, "trials", side_effect=groups) as trials:
            self.assertEqual(list(score.cho_groups(None)), [groups[1], groups[3]])
            self.assertEqual(trials.call_count, 4)
            self.assertTrue(all(c.args[2] is enc.preprocess for c in trials.call_args_list))

    def test_generated_three_study_replay_requires_verified_reference(self):
        import json
        from contextlib import ExitStack
        models = {k:[(None, dict(epoch=1, validation=.5)) for _ in range(50)] for k in enc.WINDOWS}
        groups = [[dict(label=y, pre=y, post=y, spatial=y, before=np.zeros((10,320), "f4"),
                        after=np.ones((10,320), "f4")) for y in (-1, 1)]]
        summary = dict(trials=2, participants=1, models=dict(spatial=dict(confusion=[[1,0],[0,1]])))
        with TemporaryDirectory() as folder, ExitStack() as stack:
            root = Path(folder)
            a, b = root/"first", root/"second"
            first = dict(schema="cerbro-eeg-transfer-v1", protocol=score.eeg.PROTOCOL,
                         sourceTest=summary, external=summary)
            second = dict(schema="cerbro-cho-transfer-v1", protocol=score.cho.PROTOCOL, external=summary)
            a.write_text(json.dumps(first))
            b.write_text(json.dumps(second))

            def stub(module, name, value):
                return stack.enter_context(patch.object(module, name, return_value=value))

            stub(replay, "replay", (models, {"complete":True}))
            source = stub(score.eeg, "physionet", ([], groups))
            stub(enc, "phys", groups)
            stub(score.eeg, "graz", (dict(T=[groups[0][:1]], E=[groups[0][1:]]), {}))
            stub(score, "graz", groups)
            stub(score.cho, "cohort", (groups, {}))
            stub(score, "cho_groups", iter(groups))
            stub(score.eeg, "assess", {"spatial":np.eye(2,dtype=int)[None]})
            stub(enc, "probabilities", torch.tensor([.3,.8], dtype=torch.float64))
            result = score.analyze(root, root, root, root, None, a, b)
            self.assertEqual(set(result["studies"]), {"graz","cho","source"})
            for study in result["studies"].values():
                self.assertEqual(study["models"]["post"]["balancedAccuracy"], 1.)
            source.reset_mock()
            b.write_text(json.dumps(dict(second, protocol="drift")))
            with self.assertRaisesRegex(ValueError, "protocol mismatch"):
                score.analyze(root, root, root, root, None, a, b)
            source.assert_not_called()
