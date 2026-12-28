import importlib.util
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import encoder_pairs as pairs



@unittest.skipUnless(importlib.util.find_spec("torch"), "Requires the frozen CPU encoder environment")
class EncoderPairs(unittest.TestCase):
    def setUp(self):
        import eeg_encoder_score as scoring
        self.groups = [[dict(label=i) for i in group] for group in ([-1,1], [-1,-1,-1,1])]
        self.p = {k:np.tile(x, (50,1)) for k,x in
                  dict(post=[0,.5,0,1,0,0], pre=[1,0,1,0,1,1]).items()}
        self.calls = np.array([-1,1,-1,1,-1,-1])
        matrices = np.array([[[1,0],[0,1]],[[2,1],[1,0]]])
        self.report = scoring.summarize(self.groups, self.p, matrices)

    def test_actual_vs_feasible(self):
        def joint():
            return pairs.verify(self.groups, self.p, self.calls, self.report)
        self.assertEqual(joint()["post-spatial"], dict(bothCorrect=4,corrected=0,lost=0,bothWrong=2))
        self.calls[2:4] = [1,-1]
        self.assertEqual(joint()["post-spatial"], dict(bothCorrect=3,corrected=1,lost=1,bothWrong=1))
        self.assertEqual(joint()["post-pre"], dict(bothCorrect=0,corrected=4,lost=2,bothWrong=0))

    def test_fail_closed(self):
        for invalid in (np.nan, -1, 2):
            with self.assertRaises(ValueError):
                pairs.verify(self.groups, dict(self.p,post=np.full((50,6), invalid)), self.calls, self.report)
        self.report["differences"]["post-pre"]["bootstrap95"][0] += .01
        with self.assertRaises(ValueError):
            pairs.verify(self.groups, self.p, self.calls, self.report)
