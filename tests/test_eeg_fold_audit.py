"""Synthetic groups with unequal trial counts, no recordings."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_fold_audit as folds
from test_eeg_fit_audit import write


class FoldAudit(unittest.TestCase):
    def setUp(self):
        lengths = [44 if i < 8 else 45 for i in range(60)]
        self.ids = np.repeat(np.arange(60), lengths)
        self.y = np.concatenate([np.arange(n) % 2 for n in lengths])

    def test_all_trials_exactly_once_in_validation(self):
        rows = folds.distribution(self.ids, self.y)
        self.assertEqual(len(rows), 5)
        self.assertEqual(sum(r["validationRight"] for r in rows), int(self.y.sum()))
        self.assertEqual(sum(r["validationLeft"] for r in rows), int((1-self.y).sum()))
        self.assertEqual(sum(r["trainingTrials"] for r in rows), 4*len(self.ids))
        self.assertEqual([r["batchesPerEpoch"] for r in rows], [34]*5)

    def test_reject_ungrouped_and_missing_classes(self):
        bad = self.y.copy()
        bad[self.ids == 18] = 1
        for ids, y in ((self.ids[::-1],self.y), (self.ids, bad), (self.ids, self.y*2),
                       (self.ids+1, self.y), (self.ids[:-1], self.y)):
            with self.assertRaises(ValueError):
                folds.distribution(ids,y)

    def test_structural_pairs_do_not_substitute_for_epoch_counts(self):
        with TemporaryDirectory() as d, patch.object(folds.cache, "load", return_value=dict(ids=self.ids, y=self.y)):
            root = Path(d)
            write(root, 6131, "post", 68)
            result = folds.audit(None,root)
            self.assertEqual(result["rows"][3]["post"], 1)
            self.assertEqual(result["rows"][3]["pairs"], 0)
            write(root, 6131, "pre", 67)
            with self.assertRaisesRegex(ValueError, "epoch disagree"):
                folds.audit(None,root)
