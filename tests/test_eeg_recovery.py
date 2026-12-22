"""Generated CPU epoch states only."""
from io import BytesIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_recovery as recovery
from test_eeg_fit_audit import write


def snapshot(tag, epoch, **overrides):
    data = {k: np.zeros(shape, dtype=dtype) for k, (dtype, shape) in recovery.layout().items()
            if k != "checksum"}
    data.update(tag=np.array(json.dumps(tag, sort_keys=True)), epoch=np.array(epoch),
                chosen=np.array(1), best=np.array(.7))
    for key, value in data.items():
        if key.endswith(("num_batches_tracked", ".step")):
            value[...] = 34 if key.startswith("best.") else 34 * epoch
    data.update(overrides)
    out = BytesIO()
    np.savez(out, **data, checksum=recovery.checksum(data))
    return out.getvalue()


class Recovery(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.a, self.b = self.root/"one", self.root/"two"
        for p in (self.a, self.b):
            p.mkdir(mode=0o700)
        arrays = dict(pre=np.ones(5), post=np.zeros(5), y=np.ones(5), ids=np.arange(5))
        loader = patch.object(recovery.cache, "load", return_value=arrays)
        loader.start()
        self.addCleanup(loader.stop)
        self.tag = dict(recovery.tags(arrays)["post"], seed=6100)
        self.name = "post-6100.epoch.npz"

    def test_union_prefers_finished_over_partial_and_latest_epoch(self):
        write(self.a, 6100, "pre", 1)
        (self.a/self.name).write_bytes(snapshot(self.tag, 2))
        (self.b/self.name).write_bytes(snapshot(self.tag, 11))
        target = self.root/"new"
        report = recovery.collect([self.a, self.b], None, target)
        self.assertEqual(report["savedEpochs"], 11)
        self.assertEqual(report["remainingEpochs"], 3949)
        self.assertEqual(report["absentFits"], 98)
        self.assertEqual(report["completed"]["verified"], {"pre":1, "post":0})
        self.assertEqual((target/self.name).read_bytes(), (self.b/self.name).read_bytes())
        self.assertEqual(target.stat().st_mode & 0o777, 0o700)
        with self.assertRaisesRegex(ValueError, "new recovery"):
            recovery.collect([self.a], None, target)
        write(self.a, 6100, "post", 2)
        report = recovery.collect([self.a, self.b], None)
        self.assertEqual(report["savedEpochs"], 0)
        self.assertEqual(report["completed"]["pairedByFold"], [1,0,0,0,0])

    def test_reject_rechecksummed_invalid_optimizer_rng_or_model(self):
        for mutation in ({"opt.1.step":np.array(67., dtype="f4")},
                         {"opt.2.exp_avg_sq":-np.ones(8, dtype="f4")},
                         {"rng":np.zeros(10, dtype="u1")}, {"best":np.array(np.nan)},
                         {"chosen":np.array(3)}, {"now.1.num_batches_tracked": np.array(34)}):
            with self.subTest(key=next(iter(mutation))), self.assertRaises(ValueError):
                recovery.partial(snapshot(self.tag, 2, **mutation), self.tag)
        with self.assertRaises(ValueError):
            recovery.partial(snapshot(self.tag, 3), dict(self.tag, seed=6101))

    def test_conflicts_or_links_never_publish_a_directory(self):
        (self.a/self.name).write_bytes(snapshot(self.tag, 3))
        (self.b/self.name).write_bytes(snapshot(self.tag, 3, best=np.array(.8)))
        target = self.root/"new"
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            recovery.collect([self.a, self.b], None, target)
        (self.b/self.name).unlink()
        (self.b/self.name).symlink_to(self.a/self.name)
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            recovery.collect([self.a, self.b], None, target)
        self.assertFalse(target.exists())
