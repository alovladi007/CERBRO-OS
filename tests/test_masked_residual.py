"""Generated regression fixtures. No person-level release data enters these tests."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import masked_residual as m


class DesignTests(unittest.TestCase):
    def setUp(self):
        self.ids = np.repeat(np.arange(10), np.arange(3, 13))
        self.x = np.random.default_rng(97).normal(size=(len(self.ids), 4, 4))

    def test_frozen_sources(self):
        pins = m.pins()
        self.assertEqual(pins["masked_residual.py"], hashlib.sha256(Path(m.__file__).read_bytes()).hexdigest())
        self.assertEqual(set(m.prior()), {"pre", "post"})

    def test_training_mean_and_ridge_reproduce_and_shift_is_blocked(self):
        X, residual, held, y, ridge, donors, errors = m.design(self.x, self.ids, (0, 1), 0)
        train = self.ids % 5 != 0
        self.assertEqual(X.shape, (8*train.sum(), 9))
        self.assertEqual(held.shape, (8*(~train).sum(), 9))
        self.assertTrue((self.ids[~train][donors] == self.ids[~train]).all())
        self.assertTrue((donors != np.arange(len(donors))).all())
        for j in range(8):
            s, t = divmod(j, 4)
            visible = np.delete(self.x[:, :, t], s, axis=1)
            truth = self.x[:, s, t]
            np.testing.assert_array_equal(truth[~train], y[j])
            prediction = m.original.predict(visible, truth, train)
            np.testing.assert_allclose(ridge[j], prediction, atol=1e-14)
            np.testing.assert_allclose(errors[j, :, 0], truth[~train]-truth[train].mean())
            np.testing.assert_allclose(errors[j, :, 2], truth[~train]-prediction[donors])
            np.testing.assert_allclose(residual.reshape(8, -1)[j].mean(), 0., atol=5e-8)
            design = X.reshape(8, -1, 9)[j]
            np.testing.assert_allclose(design[:, :3].mean(axis=0), 0., atol=1e-7)
            self.assertTrue((design[:, s+3] == 1).all() and (design[:, t+5] == 1).all())

    def test_target_is_never_used_as_predictor_and_no_future_position_is_visible(self):
        train = self.ids % 5 != 0
        base = m.task(self.x, 1, 2, 1, train)
        alt = self.x.copy()
        alt[:, 1, :] *= 4
        alt[:, :, 3] -= 40
        np.testing.assert_array_equal(m.task(alt, 1, 2, 1, train)[0], base[0])
        alt = self.x.copy()
        alt[~train, 1, 2] += 1e6
        changed = m.task(alt, 1, 2, 1, train)
        np.testing.assert_array_equal(changed[2], base[2])
        self.assertEqual(changed[3], base[3])
        alt[~train, 2, 2] += 10
        changed = m.task(alt, 1, 2, 1, train)
        np.testing.assert_array_equal(changed[0][train], base[0][train])
        np.testing.assert_array_equal(changed[2][train], base[2][train])

    def test_equal_people_and_paired_resampling(self):
        values = np.broadcast_to(self.ids[None, :, None], (8, len(self.ids), 2))
        out = m.subject_mean(values, self.ids)
        self.assertEqual(out.mean(), 4.5)
        self.assertNotEqual(values.mean(), out.mean())
        draws = np.random.default_rng(32).integers(0, 10, size=(86, 10))
        delta = out[:, 0]-4
        estimate = m.contrast(delta, draws)
        self.assertEqual(estimate["improved"], 4)
        self.assertEqual(estimate["tied"], 1)
        self.assertAlmostEqual(estimate["mean"], .5)
        self.assertAlmostEqual(np.mean(estimate["byFold"]), .5)
        np.testing.assert_allclose(estimate["bootstrap95"], np.percentile(delta[draws].mean(axis=1), [2.5, 97.5]))

    def test_worker_rejects_wrong_montage_or_grouping(self):
        for bad in [(0, 5), (0, 2), (1, 0)]:
            with self.assertRaises(ValueError):
                m.design(self.x, self.ids, bad, 0)
        with self.assertRaises(ValueError):
            m.design(self.x, self.ids, (0, 1), -1)
        with self.assertRaises(ValueError):
            m.design(self.x, np.arange(len(self.x)), (0, 1), 0)
        self.x[2, 3, 2] = np.nan
        with self.assertRaises(ValueError):
            m.design(self.x, self.ids, (0, 1), 0)


class ModelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import torch
        torch.set_num_threads(1)
        torch.use_deterministic_algorithms(True)

    def test_numeric_checkpoint_and_independent_prediction(self):
        rng = np.random.default_rng(7)
        X = rng.normal(size=(29, 9)).astype("<f4")
        y = rng.normal(size=len(X)).astype("<f4")
        test = rng.normal(size=(13, 9)).astype("<f4")
        seed = m.SEEDS[0]
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            args = [root, "test", "binding", X, y, test, seed]
            with self.assertRaises(ValueError):
                m.checkpoint(*args, True)
            output, gap, log = m.checkpoint(*args, False)
            self.assertFalse(log["reused"])
            self.assertLess(gap, .00005)
            check, _, reused = m.checkpoint(*args, True)
            self.assertTrue(reused["reused"])
            self.assertEqual(log["sha256"], reused["sha256"])
            np.testing.assert_array_equal(output, check)
            np.testing.assert_array_equal(output, m.replay(m.fit(X, y, seed), test)[0])
            for i, v in [(2, "changed"), (3, X+1), (4, y+1), (5, test+1), (6, m.SEEDS[1])]:
                alternate = args.copy()
                alternate[i] = v
                with self.assertRaises(ValueError):
                    m.checkpoint(*alternate, True)
            p = root/"test.weights"
            data = p.read_bytes()
            p.write_bytes(data[:-1]+bytes([data[-1]^1]))
            with self.assertRaises(ValueError):
                m.checkpoint(*args, False)
            p.write_bytes(data[:100])
            with self.assertRaises(ValueError):
                m.checkpoint(*args, True)
            p.unlink()
            p.symlink_to(root/"absent")
            with self.assertRaises(ValueError):
                m.checkpoint(*args, False)

    def test_end_to_end_grouping_rotation_and_measured_effects(self):
        ids = np.repeat(np.arange(60), 4)
        x = np.random.default_rng(12).normal(size=(len(ids), 10, 4))
        ref = m.controls.score(x, ids, (0, 5))
        logs = []
        with tempfile.TemporaryDirectory() as d, patch.object(m, "EPOCHS", 1):
            args = (x, ids, (0, 5), "pre", "original", "generated", Path(d))
            result = m.experiment(*args, False, logs, ref)
            self.assertEqual(len(logs), 15)
            retried = m.experiment(*args, True, [], ref)
            self.assertEqual(result, retried)
        losses = result["mse"]
        self.assertAlmostEqual(losses["combined"]-losses["ridge"], result["change"]["mean"])
        self.assertAlmostEqual(losses["rotatedCombined"]-losses["rotatedRidge"], result["rotatedChange"]["mean"])
        self.assertLessEqual(losses["combined"], np.mean([losses["seed"+str(seed)] for seed in m.SEEDS]))


if __name__ == "__main__":
    unittest.main()
