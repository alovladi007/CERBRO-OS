"""Private inventory checks use only generated weights."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_run_ledger as ledger
from test_eeg_fit_audit import write
from test_eeg_recovery import snapshot


class Ledger(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.data = dict(pre=np.ones(5), post=np.zeros(5), y=np.ones(5), ids=np.arange(5))
        self.enterContext(patch.object(ledger.runner.cache, "load", return_value=self.data))
        self.enterContext(patch.object(ledger.runner.folds, "audit", return_value={"rows": []}))

    def test_private_slots_and_interruption(self):
        write(self.root, 6100, "pre", 1)
        tag = dict(ledger.runner.recovery.tags(self.data)["post"], seed=6100)
        (self.root/"post-6100.epoch.npz").write_bytes(snapshot(tag, 3))
        out = ledger.snapshot(self.root, None)
        self.assertEqual((out["completeFits"], out["completePairs"], out["partialFits"],
                          out["missingFits"], out["remainingEpochs"]), (1, 0, 1, 98, 3957))
        self.assertFalse({"seed","slots","path","folds"} & out.keys())
        path = self.root/("inventory-"+out["ledgerSha256"]+".json")
        self.assertEqual(path.stat().st_mode & 0o077, 0)
        slots = json.loads(path.read_text())["slots"]
        self.assertEqual(len({(s["seed"],s["window"]) for s in slots}),100)
        self.assertEqual([s["status"] for s in slots[:3]], ["complete","partial","missing"])
        self.assertEqual(out,ledger.snapshot(self.root, None))
        write(self.root, 6100, "post", 2)
        newer = ledger.snapshot(self.root, None)
        self.assertEqual(newer["completePairs"],1)
        self.assertNotEqual(newer["ledgerSha256"],out["ledgerSha256"])
        self.assertEqual(len(list(self.root.glob("inventory-*"))),2)

    def test_no_overwrite_or_concurrent_snapshot(self):
        with ledger.runner.lease(self.root), self.assertRaises(RuntimeError):
            ledger.snapshot(self.root, None)
        ledger.snapshot(self.root, None)
        path = next(self.root.glob("inventory-*"))
        path.write_text("damaged")
        with self.assertRaises(ValueError):
            ledger.snapshot(self.root, None)
        self.assertEqual(path.read_text(),"damaged")
        path.unlink()
        path.symlink_to(self.root/"missing")
        with self.assertRaises(ValueError):
            ledger.snapshot(self.root, None)
