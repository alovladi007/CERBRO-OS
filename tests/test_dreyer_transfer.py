"""Generated event schedule transfer and overlap controls."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import dreyer_transfer as study


class ScheduleTransfer(unittest.TestCase):
    def test_never_fit_on_the_target_group(self):
        source = [(0,1,[0,1,0,1]),(1,1,[0,1,0,1]),(1,2,[1,0,1,0])]
        target = [(2,1,[1,0,1,0]),(3,2,[1,0,1,0])]
        rows = study.predict(source,target)
        self.assertEqual(rows[0][3],[[0,1,0,1],[0,0,0,0],[0,1,0,1]])
        self.assertEqual(rows[1][3][2],[1,0,1,0])
        target[0] = (2,1,[0,1,0,1])
        self.assertEqual(study.predict(source,target)[0][3],rows[0][3])
        with self.assertRaises(ValueError):
            study.predict(source,target+[(0,2,[0,1])])

    def test_paired_changes_and_independent_votes(self):
        training = [(0,1,[0,1,0,1]),(1,2,[1,0,1,0])]
        rows = study.predict(training,[(2,1,[0,1,0,1]),(3,2,[1,0,1,0])])
        result = study.summarize(rows)
        study.independent(training,rows,result)
        self.assertEqual(result["gain"],.5)
        self.assertEqual(result["gain95"],[.5,.5])
        self.assertEqual(result["byHand"],[[4,0,0,0],[0,4,0,0]])
        rows[0][3][0][1] = 1
        with self.assertRaises(ValueError):
            study.independent(training,rows,result)
