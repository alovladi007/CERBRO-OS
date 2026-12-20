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

    def test_numpy_replay_checks_loss_and_batch_counters(self):
        from unittest.mock import patch
        import eeg_numpy_replay as independent

        arrays = dict(ids=np.arange(60), y=np.zeros(60, dtype=np.float32),
                      pre=np.zeros((60, 1, 10, 320), dtype=np.float32))
        with tempfile.TemporaryDirectory() as d, patch.object(independent.cache, "load", return_value=arrays):
            root = Path(d)
            path = write(root, 6100, "pre", 0)
            with np.load(path) as z:
                state = dict(z)
            info = json.loads(str(state.pop("metadata")))
            with self.assertRaisesRegex(ValueError, "Batch count"):
                independent.evaluate(root, None)
            for key in state:
                if key.endswith("tracked"):
                    state[key] += 2
            digest = sha256()
            for key in sorted(state):
                digest.update(key.encode())
                digest.update(state[key].tobytes())
            info["digest"] = digest.hexdigest()
            np.savez(path, metadata=json.dumps(info), **state)
            with self.assertRaisesRegex(ValueError, "Validation mismatch"):
                independent.evaluate(root, None)
            info["validation"] = float(np.log(2))
            np.savez(path, metadata=json.dumps(info), **state)
            report = independent.evaluate(root, None)
            self.assertEqual(report["verified"], dict(pre=1, post=0))
            self.assertLess(report["maxAbsoluteError"], 1e-15)
            self.assertFalse(report["complete"])

    def test_union_counts_shared_fits_once_and_checks_every_copy(self):
        with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
            left, right = Path(a), Path(b)
            write(left, 6100, "pre", 1)
            other = write(right, 6100, "pre", 1)
            write(right, 6100, "post", 2)
            self.assertEqual(fits.audit(left, right)["verified"], dict(pre=1, post=1))
            self.assertEqual(fits.audit(right, left)["pairedByFold"], [1, 0, 0, 0, 0])
            self.assertEqual(fits.audit(left)["verified"]["post"], 0)
            with np.load(other) as archive:
                state = dict(archive)
            info = json.loads(str(state.pop("metadata")))
            np.savez(other, metadata=json.dumps(dict(info, validation=.99)), **state)
            with self.assertRaisesRegex(ValueError, "Conflicting copies"):
                fits.audit(left, right)
            write(right, 6100, "pre", 3)
            with self.assertRaisesRegex(ValueError, "Conflicting copies"):
                fits.audit(left, right)
            write(right, 6100, "pre", 1, corrupt=True)
            with self.assertRaisesRegex(ValueError, "content changed"):
                fits.audit(left, right)
