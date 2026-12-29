"""Public metadata and generated binary tracks. No recording files are inputs to this suite."""
from itertools import permutations
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import neonatal_review as nr


def bits(s):
    return np.array(list(map(int,s)), dtype=np.int8)


class Review(unittest.TestCase):
    def test_frozen_public_sources_only(self):
        self.assertTrue(all(nr.digest(ROOT/name)==pin for name,pin in nr.PINS.items()))
        study = nr.source.frozen()
        self.assertEqual(study["coverage"]["complete"],402825)
        self.assertEqual(study["votes"],[328983,23230,11353,39259])
        self.assertEqual(nr.PLAN,"5198ddbd0d2469ec79be030ae4976eda95741f89")

    def test_all_agree_and_no_dissent(self):
        x = np.zeros((3,13),dtype=np.int8)
        a = nr.recording(x)
        for p,r in a.items():
            self.assertEqual((r["noSplit"],r["empty"],r["eligible"],r["fractional"]),(3,0,39,3))
            self.assertEqual(r["labels"][1]["eligible"],0)
            self.assertAlmostEqual(r["reviewed"],39*p/100)
        report = nr.summarize([a,a,a])
        for group in report:
            for policy in nr.POLICIES:
                self.assertEqual(group["pooledYield"][policy],0.)
                self.assertIsNone(group["pooledCoverage"][policy])
                self.assertEqual(group["recording"][policy]["interval"],[0.,0.])

    def test_one_second_split_and_no_eligible_pair(self):
        zero, one = bits("0"), bits("1")
        for p,r in nr.pair(zero,one,one).items():
            self.assertEqual((r["empty"],r["noSplit"],r["eligible"]),(1,0,0))
            self.assertEqual(r["reviewed"],0)
        for p,r in nr.recording(np.array([zero,zero,one])).items():
            self.assertEqual((r["eligible"],r["dissent"],r["empty"],r["noSplit"]),(1,1,2,1))
            for k in nr.POLICIES:
                self.assertAlmostEqual(r[k],p/100)

    def test_distances_do_not_wrap_or_cross_recordings(self):
        ix,d = nr.distances(bits("0000000001"),bits("0000000000"))
        np.testing.assert_array_equal(ix,np.arange(9))
        np.testing.assert_array_equal(d,np.arange(9,0,-1))
        x = nr.inclusion(d,20)
        np.testing.assert_allclose(x,[0,0,0,0,0,0,0,.8,1])
        self.assertEqual(nr.inclusion(np.array([1,1,2,2,3]),20).tolist(),[.5,.5,0,0,0])

    def test_withheld_changes_only_the_outcomes(self):
        a,b = bits("000111110000"),bits("001111111000")
        no_dissent = nr.pair(a,b,a)
        complete = nr.pair(a,b,1-a)
        for p in nr.BUDGETS:
            x,y = no_dissent[p],complete[p]
            for field in ("eligible","reviewed","fractional"):
                self.assertEqual(x[field],y[field])
            for z in (0,1):
                self.assertEqual(x["labels"][z]["reviewed"],y["labels"][z]["reviewed"])
            for method in nr.POLICIES:
                self.assertAlmostEqual(x[method],0)
                self.assertAlmostEqual(y[method],x["reviewed"])

    def test_all_permutations_and_time_reversal(self):
        a = np.array([bits(x) for x in ("110110000010011","010001001010011","011101100101010")])
        base = nr.recording(a)
        self.assertEqual(base[10]["eligible"],3*15-2*base[10]["dissent"])
        for order in permutations(range(3)):
            trial = nr.recording(a[list(order),::-1])
            for p in nr.BUDGETS:
                for key in ("dissent","reviewed",*nr.POLICIES):
                    self.assertAlmostEqual(trial[p][key],base[p][key])

    def test_label_matched_and_unrestricted_denominators(self):
        a = bits("111111000000000000001")
        b = a.copy()
        b[0] = 0
        h = a.copy()
        h[1] = 0
        r = nr.pair(a,b,h)[10]
        self.assertEqual(r["eligible"],20)
        self.assertAlmostEqual(r["reviewed"],2.)
        self.assertEqual(r["proximity"],1)
        self.assertAlmostEqual(r["uniform"],.1)
        self.assertAlmostEqual(r["matched"],2/6)
        self.assertAlmostEqual(r["reverse"],0.)

    def test_pooling_is_distinct_from_recording_level_effect(self):
        x = nr.recording(np.array([bits(s) for s in ("0","0","1")]))
        y = nr.recording(np.zeros((3,20),np.int8))
        r = nr.summarize([x,y])[1]
        self.assertAlmostEqual(r["recording"]["proximity"]["mean"],.5)
        self.assertAlmostEqual(r["pooledYield"]["proximity"],1/61)
        self.assertAlmostEqual(r["pooledCoverage"]["uniform"],.1)
        self.assertAlmostEqual(r["recording"]["gainOverMatched"]["mean"],0.)
        self.assertTrue(r["primary"])

    def test_paired_resampling_reproduces_whole_array(self):
        a = np.arange(63,dtype=float).reshape(3,21)/100
        mean,interval = nr.bootstrap(a)
        rng = np.random.Generator(np.random.PCG64(2609))
        samples = rng.integers(0,3,size=(10000,3),dtype=np.int64)
        np.testing.assert_allclose(a.mean(axis=0),mean,atol=1e-12)
        np.testing.assert_allclose(np.quantile(a[samples].mean(axis=1),[.025,.975],axis=0),interval,atol=1e-12)

    def test_reject_invalid_arrays_and_unplanned_budget(self):
        a = bits("0000")
        for invalid in (bits(""),a[:-1],a.reshape(1,4),a.astype(float),a.astype(np.uint8),bits("1002"),a-1):
            with self.assertRaises(ValueError):
                nr.pair(a,a,invalid)
        with self.assertRaises(ValueError):
            nr.inclusion(np.ones(3,dtype=np.int8),15)
        with self.assertRaises(ValueError):
            nr.inclusion(np.array([0,1,2]),10)
        with self.assertRaises(ValueError):
            nr.recording(np.stack((a,a)))
        with self.assertRaises(ValueError):
            nr.bootstrap(np.full((79,21),np.nan))

    def test_malformed_code_pin_cannot_reach_annotation_reader(self):
        with patch.object(nr.source,"inputs") as reader,self.assertRaises((ValueError,KeyError)):
            nr.frozen(ROOT, "0"*64)
        reader.assert_not_called()


if __name__=="__main__":
    unittest.main()
