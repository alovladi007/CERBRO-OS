"""Properties of the training-only covariance projection with synthetic arrays."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import covariance_pca as pca


def inputs(n):
    x = np.random.default_rng(n).normal(size=(n, 3, 10, 16))
    cov = x@x.transpose(0, 1, 3, 2)
    return cov/np.trace(cov, axis1=2, axis2=3)[:, :, None, None]


class ProjectionTests(unittest.TestCase):
    def test_diagonal_and_nearly_singular(self):
        covs = np.stack([np.eye(10)/10, np.diag([1.]+[0.]*9)])
        values = pca.log_vectors(covs)
        self.assertEqual(values.shape, (2, 55))
        i, j = np.triu_indices(10)
        self.assertTrue(np.all(values[:, i != j] == 0))
        np.testing.assert_allclose(values[0, i == j], np.log(.1))
        np.testing.assert_allclose(values[1, i == j], np.log([.91]+[.01]*9))

    def test_invalid_covariance_and_degenerate_training_fail(self):
        for bad in (np.eye(10), np.diag([2., -1.]+[0.]*8), np.ones((10, 10))*np.nan):
            with self.assertRaises(ValueError):
                pca.log_vectors(bad[None])
        flat = np.tile(np.eye(10)/10, (12, 3, 1, 1))
        with self.assertRaisesRegex(ValueError, "Non-unique"):
            pca.project(flat, inputs(4))

    def test_held_out_inputs_do_not_change_training_basis(self):
        x, held = inputs(75), inputs(15)
        z, checks = pca.project(x, held)
        alternate, other = pca.project(x, np.concatenate([held, inputs(7)]))
        self.assertEqual(z.shape, (90, 12))
        self.assertEqual(checks, other)
        np.testing.assert_allclose(z, alternate[:90], atol=1e-10)
        np.testing.assert_allclose(z[:75].mean(axis=0), 0, atol=1e-12)
        self.assertTrue(all(4/55 <= c["fraction"] <= 1 and c["projectorMaxError"] < 1e-9 for c in checks))


if __name__ == "__main__":
    unittest.main()
