"""Generated group maps. Verify split logic, adjustment and fail-closed checks."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import atlas_centers as centers


class CenterMaps(unittest.TestCase):
    def setUp(self):
        self.x = np.random.default_rng(713).normal(size=(2, 4, 45))

    def test_full_matrix_direction_and_averaging_before_normalization(self):
        self.x[0, 1] *= 100
        result = centers.analyze(self.x, 10)["raw"]
        x, y = self.x
        expected = np.corrcoef(np.vstack((x, y)))[:4, 4:]
        np.testing.assert_allclose(expected, result["matrix"], rtol=0, atol=1e-12)
        self.assertAlmostEqual(np.trace(expected)/4, result["same"]["mean"])
        self.assertAlmostEqual((expected.sum()-np.trace(expected))/12, result["different"]["mean"])
        omitted = []
        for k in range(4):
            keep = np.arange(4) != k
            m = expected[np.ix_(keep, keep)]
            omitted.append((m.sum()-np.trace(m))/6)
            self.assertAlmostEqual(np.corrcoef(x[k], y[keep].mean(axis=0))[0, 1], result["heldEEG"][k])
            self.assertAlmostEqual(np.corrcoef(y[k], x[keep].mean(axis=0))[0, 1], result["heldFMRI"][k])
        np.testing.assert_allclose(result["omissionRange"], [min(omitted), max(omitted)])

    def test_adjusted_values_ignore_endpoint_and_class_shifts(self):
        values = centers.project(self.x, 10)
        i, j = np.triu_indices(10, 1)
        self.x[0, 2] += np.sin(i)+np.sin(j)+3*(j-i == 5)
        shifted = centers.project(self.x, 10)
        self.assertFalse(np.allclose(values["raw"], shifted["raw"]))
        np.testing.assert_allclose(values["adjusted"], shifted["adjusted"], atol=1e-12)

    def test_group_map_rejections(self):
        for x in (self.x[:, :3], self.x[:, :, :-1], self.x*np.nan, np.ones_like(self.x)):
            with self.assertRaises(ValueError):
                centers.project(x, 10)

    def test_stream_rejects_links_and_altered_bytes(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/"test.zip"
            original = b"x"*141000
            meta = dict(bytes=len(original), sha256=hashlib.sha256(original).hexdigest())
            path.write_bytes(original)
            with centers.verified_stream(path, meta) as handle:
                self.assertEqual(handle.read(), original)
            link = path.with_name("alias")
            link.symlink_to(path)
            with self.assertRaises(ValueError):
                centers.verified_stream(link, meta)
            path.write_bytes(original[:-1]+b"y")
            with self.assertRaises(ValueError):
                centers.verified_stream(path, meta)
