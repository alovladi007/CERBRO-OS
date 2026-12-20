"""Generated reference stages only. Check absent support, weighting and pairing."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_linear_stages as study


class StageRecall(unittest.TestCase):
    def setUp(self):
        self.hist = np.zeros((78,5,4),dtype=np.int64)
        self.hist[0,1] = [5,5,0,0]
        self.hist[1,1] = [0,0,2,0]
        self.hist[2,1] = [2,0,0,0]
        self.first = np.zeros((78,5,5),dtype=np.int64)
        self.second = np.zeros_like(self.first)
        for m,correct in ((self.first,2),(self.second,1)):
            m[:,1,1] = self.hist[:,1,0]+self.hist[:,1,correct]
            m[:,1,0] = self.hist[:,1].sum(axis=1)-m[:,1,1]

    def test_exclude_without_support_and_resample_whole_people(self):
        row = study.stage_row(self.hist,self.first,self.second,1)
        self.assertEqual(row["people"],3)
        self.assertEqual(row["epochs"],14)
        self.assertAlmostEqual(row["pooled"]["value"],3/14)
        self.assertAlmostEqual(row["equalPerson"]["value"],-1/6)
        self.assertEqual(row["equalPerson"]["bootstrap95"],[-1,.5])
        self.assertEqual(row["pooled"]["bootstrap95"],[-1,.5])

    def test_reject_missing_or_changed_stages(self):
        for k in (0,-1,5,False):
            with self.assertRaises(ValueError):
                study.stage_row(self.hist,self.first,self.second,k)
        self.hist[1,1] = [0,2,0,0]
        with self.assertRaises(ValueError):
            study.stage_row(self.hist,self.first,self.second,1)
