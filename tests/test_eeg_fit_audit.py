"""Synthetic model-shaped files for the offline checkpoint gate."""
from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_fit_audit as fits


def write(root, seed, window, value, corrupt=False):
    h = sha256()
    weights = {}
    for k in sorted(fits.TENSORS):
        a = np.full(fits.TENSORS[k], value, dtype="<i8" if k.endswith("tracked") else "<f4")
        h.update(k.encode())
        h.update(a.tobytes())
        weights[k] = a
    metadata = dict(seed=seed, window=window, epoch=2, validation=.62,
                    identity=fits.identity(), digest=h.hexdigest())
    if corrupt:
        weights["14.bias"][0] += 1
    p = root / f"{window}-{seed}.npz"
    np.savez(p, metadata=json.dumps(metadata), **weights)
    return p


class FitAudit(unittest.TestCase):
    def test_pairing_partial_and_complete(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            for i in range(100):
                if i != 33:
                    write(root, 6100+i//2, fits.WINDOWS[i%2], i)
            (root/"post-6116.epoch.npz").write_bytes(b"incomplete")
            info = fits.audit(root)
            self.assertFalse(info["complete"])
            self.assertEqual(info["pairedByFold"],[10,9,10,10,10])
            self.assertEqual(info["verified"],dict(pre=50,post=49))
            write(root,6116,"post",33)
            self.assertTrue(fits.audit(root)["complete"])

    def test_wrong_label_corruption_and_duplicate_fit(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            write(root,6100,"pre",1).rename(root/"post-6100.npz")
            with self.assertRaisesRegex(ValueError,"window mismatch"):
                fits.audit(root)
            write(root,6100,"post",2,corrupt=True)
            with self.assertRaisesRegex(ValueError,"content changed"):
                fits.audit(root)
            write(root,6100,"pre",2)
            write(root,6100,"post",2)
            with self.assertRaisesRegex(ValueError,"Repeated fitted"):
                fits.audit(root)
