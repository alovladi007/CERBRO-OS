"""Regression tests with generated epochs only."""
import sys
from pathlib import Path
import unittest
from tempfile import TemporaryDirectory

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_linear as linear


class LinearSleep(unittest.TestCase):
    def setUp(self):
        generator = np.random.default_rng(813)
        self.rows = []
        for person in range(15):
            y = np.repeat(np.arange(5), [8,3,6,4,9])
            x = generator.normal(size=(len(y),37))
            x[:,3] += y
            self.rows.append((person,x,y,np.ones(len(y),bool)))

    def test_weighted_augmented_design_without_compression(self):
        g,r = linear.train_statistics(self.rows)
        for selection in linear.GROUPS.values():
            data = [(x[:,selection],y) for i,x,y,_ in self.rows if i%5!=0]
            x,y = (np.concatenate(group) for group in zip(*data))
            weights = 1/(5*np.bincount(y)[y])
            mu = weights@x
            scale = np.sqrt(weights@((x-mu)**2))
            z = (x-mu)/scale
            width = z.shape[1]
            w = np.sqrt(weights)[:,None]
            a = np.vstack((z*w,.1*np.eye(width)))
            b = np.vstack(((np.eye(5)[y]-.2)*w,np.zeros((width,5))))
            beta = np.linalg.lstsq(a,b,rcond=None)[0]
            fitted = linear.fit(g,r,0,selection)
            for model in fitted:
                np.testing.assert_allclose(np.column_stack([x,np.ones(len(y))])@model,
                                           .2+z@beta, atol=1e-11,rtol=0)

    def test_neither_held_night_changes_fit(self):
        g,r = linear.train_statistics(self.rows)
        expected = linear.fit(g,r,0,slice(0,24))
        old = self.rows[0]
        self.rows.append((0,old[1]+5000,4-old[2],old[3]))
        g,r = linear.train_statistics(self.rows)
        for a,b in zip(expected,linear.fit(g,r,0,slice(0,24))):
            np.testing.assert_array_equal(a,b)

    def test_inconsistent_solvers_or_missing_folds_stop(self):
        with self.assertRaises(ValueError):
            linear.train_statistics(self.rows[:4])
        with self.assertRaises(ValueError):
            linear.predict(np.ones((3,2)),(np.ones((3,5)),np.zeros((3,5))))

    def test_cache_fingerprint_is_required(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root/"index").write_bytes(b"not the inventory")
            with self.assertRaises(ValueError):
                list(linear.nights(root,{}))
