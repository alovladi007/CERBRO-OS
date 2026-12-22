"""Generated counts only. Check paired uncertainty and missing stages."""
import sys
from pathlib import Path
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_channels as channels


class ChannelChecks(unittest.TestCase):
    def test_joint_draws_preserve_dependence_and_person_weights(self):
        forest = np.zeros((78,4),dtype=np.int64)
        forest[0,1] = 2
        forest[1,2] = 8
        ridge = forest.copy()
        same = channels.compare(forest, ridge)
        self.assertEqual((same["people"],same["epochs"]), (2,10))
        self.assertAlmostEqual(same["forestPooled"]["value"], -0.6)
        self.assertEqual(same["forestPerson"]["value"], 0)
        for key in ("gapPooled","gapPerson"):
            self.assertEqual(same[key], dict(value=0,bootstrap95=[0,0]))
        # Reversing the model response doubles the individual differences.
        opposite = channels.compare(forest,ridge[:,[0,2,1,3]])
        self.assertAlmostEqual(opposite["gapPooled"]["value"], -1.2)
        self.assertEqual(opposite["gapPerson"]["bootstrap95"], [-2,2])
        self.assertEqual(set(opposite), {"people","epochs","forestPooled","forestPerson","gapPooled","gapPerson"})

    def test_fail_when_aggregate_support_hides_a_person_mismatch(self):
        x = np.ones((78,4),dtype=np.int64)
        y = x.copy()
        y[1,1] += 1
        y[0,1] -= 1
        for bad in [y,x.astype(float),-x,x[:77]]:
            with self.assertRaises(ValueError):
                channels.compare(x,bad)
        x[1:] = 0
        with self.assertRaises(ValueError):
            channels.compare(x,x)
