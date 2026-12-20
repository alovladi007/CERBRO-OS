"""Generated signal controls for standard and packed imagery transfer."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import transfer_pairs as paired


class PackedSource(unittest.TestCase):
    def test_order_and_spectral_validation_independent_of_discarded_cues(self):
        rng = np.random.default_rng(31)
        x = rng.normal(size=(10,2100))
        local = paired.study.local(x)
        events = [(0,400,"T0"),(400,440,"T1"),(840,400,"T0"),(1240,440,"T2")]
        row = dict(sequence=[-1,2],pre=paired.study.mi.contrast(local[:,880:1200]),
                   post=paired.study.mi.contrast(local[:,1360:1680]))
        with patch.object(paired.study,"electrodes",return_value=x):
            paired.spatial_features(b"sample",local,events,[row])
            expected = paired.study.features(x[:,1360:1680])[1]
            np.testing.assert_array_equal(row["spatial"],expected)
            with self.assertRaises(ValueError):
                paired.spatial_features(b"sample",local[::-1],events,[row])
            with self.assertRaises(ValueError):
                paired.spatial_features(b"sample",local,events,[dict(row,sequence=[0,0])])
            with self.assertRaises(ValueError):
                paired.spatial_features(b"sample",local,events,[dict(row,pre=row["post"])])

    def test_unpacked_release_uses_original_reader_and_mixed_cache_uses_pinned_groups(self):
        with TemporaryDirectory() as tmp, patch.object(paired.study,"physionet") as plain, \
                patch.object(paired.imagery,"reference",return_value={}) as ref, \
                patch.object(paired.imagery,"groups") as groups:
            root = Path(tmp).resolve()
            paired.source_groups(root)
            plain.assert_called_once_with(root)
            groups.assert_not_called()
            (root/"test.edf.z").touch()
            paired.source_groups(root)
            ref.assert_called_once()
            groups.assert_called_once_with(root,{},enrich=paired.spatial_features)
