"""Use generated arrays only. Never download EEG or write to the source tree."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_training_cache as cache


class TrainingInputs(unittest.TestCase):
    def test_160hz_centering_scale_and_rejection(self):
        x = np.random.default_rng(76).normal(size=(10,320))
        a = cache.normalize(x)
        self.assertEqual(a.dtype,np.float32)
        np.testing.assert_allclose(a.mean(axis=0),0,atol=1e-6)
        np.testing.assert_allclose(a.mean(axis=1),0,atol=1e-6)
        self.assertAlmostEqual(float(np.mean(a*a)),1,places=6)
        np.testing.assert_allclose(cache.normalize(x*4+10),a,atol=1e-6)
        for bad in (x[:9], x[:,:319], np.zeros_like(x), np.full_like(x,np.nan)):
            with self.assertRaises(ValueError):
                cache.normalize(bad)

    def test_reject_drift_reordering_extra_fields_and_links(self):
        with tempfile.TemporaryDirectory() as d, patch.object(cache,"SHAPES",{"x":((3,),"<i8")}):
            path = Path(d)/"data.npz"
            arrays = {"x":np.arange(3,dtype="<i8")}
            with patch.object(cache,"PIN",cache.digest(arrays)):
                np.savez(path, **arrays)
                np.testing.assert_array_equal(cache.load(path)["x"],arrays["x"])
                link = Path(d)/"link.npz"
                link.symlink_to(path)
                with self.assertRaises(ValueError):
                    cache.load(link)
                for bad in ({"x":arrays["x"][::-1]}, {"x":arrays["x"].astype(float)},
                            dict(**arrays,y=np.zeros(1)), {"x":np.arange(4)}):
                    np.savez(path,**bad)
                    with self.assertRaises(ValueError):
                        cache.load(path)

    def test_incomplete_input_cannot_create_or_replace_cache(self):
        with tempfile.TemporaryDirectory() as d, patch.object(cache,"training_groups",return_value=[]):
            path = Path(d)/"data.npz"
            with self.assertRaises(ValueError):
                cache.stage(Path(d),path)
            self.assertFalse(path.exists())
            path.write_bytes(b"existing")
            with self.assertRaises(ValueError):
                cache.stage(Path(d),path)
            self.assertEqual(path.read_bytes(),b"existing")

    def test_mapped_training_inputs_are_private_and_pinned(self):
        arrays = dict(x=np.arange(60, dtype="<f4").reshape(5,12), y=np.arange(5, dtype="<i8"))
        shapes = {k:(v.shape,v.dtype.str) for k,v in arrays.items()}
        with tempfile.TemporaryDirectory() as d, patch.object(cache, "SHAPES", shapes):
            path = Path(d)/"data.npz"
            with patch.object(cache, "PIN", cache.digest(arrays)):
                np.savez(path, **arrays)
                original = path.read_bytes()
                mapped = cache.load(path, mapped=True)
                for k, a in mapped.items():
                    self.assertIsInstance(a, np.memmap)
                    np.testing.assert_array_equal(a, arrays[k])
                    a[0] = 1000
                self.assertEqual(path.read_bytes(), original)
                del a, mapped
                np.savez(path, x=arrays["x"][::-1], y=arrays["y"])
                with self.assertRaisesRegex(ValueError, "tensors changed"):
                    cache.load(path, mapped=True)
                np.savez_compressed(path, **arrays)
                with self.assertRaisesRegex(ValueError, "uncompressed"):
                    cache.load(path, mapped=True)
                np.testing.assert_array_equal(cache.load(path)["x"], arrays["x"])
