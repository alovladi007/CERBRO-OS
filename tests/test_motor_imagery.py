"""Generated event controls and aggregate invariants only."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import sys
import unittest

import numpy as np

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import physionet_imagery as mi
import physionet_controls as controls
from physionet_fetch import IMAGERY, NAMES


class MotorImagery(unittest.TestCase):
    def test_release_membership_and_cohort(self):
        self.assertFalse(set(IMAGERY).intersection(NAMES))
        self.assertEqual(len(set(IMAGERY)),327)
        self.assertEqual({n[5:7] for n in IMAGERY},{"04","08","12"})
        rows=[dict(run=r,label=y) for r in mi.RUNS for y in [-1,1] for _ in range(3)]
        self.assertTrue(mi.eligible(rows))
        self.assertFalse(mi.eligible(rows[1:]))
        with self.assertRaisesRegex(ValueError,"Insufficient"):
            mi.evaluate([[]]*30,[[]]*19)

    def test_annotation_history_and_windows(self):
        t=np.arange(3200)/160
        signals=np.stack([20*np.sin(2*np.pi*10*t),10*np.sin(2*np.pi*10*t)])
        events=[(0,640,"T0"),(640,640,"T1"),(1280,640,"T0"),(1920,640,"T2")]
        rows=mi.trials(signals,events,4,Counter())
        self.assertEqual([r["sequence"] for r in rows],[[0,1],[-1,2]])
        self.assertAlmostEqual(rows[1]["post"][0],np.log10(4),places=8)
        # Corrupt just the first post window. Its instruction still occurred.
        signals[0,820]=1000
        audit=Counter()
        clean=mi.trials(signals,events,4,audit)
        self.assertEqual(audit["amplitude"],1)
        self.assertEqual(clean[0]["sequence"],[-1,2])
        np.testing.assert_allclose(clean[0]["pre"],rows[1]["pre"])
        events[-1]=(1920,400,"T2")
        self.assertFalse(mi.trials(signals,events,4,audit))
        self.assertEqual(audit["timing"],1)

    def test_pre_cue_features_never_read_post_cue(self):
        rng=np.random.default_rng(21)
        signals=rng.normal(0,10,(2,1500))
        events=[(0,640,"T0"),(640,640,"T1")]
        a=mi.trials(signals,events,8,Counter())[0]
        signals[:,640:]=rng.normal(0,10,(2,860))
        b=mi.trials(signals,events,8,Counter())[0]
        np.testing.assert_array_equal(a["pre"],b["pre"])
        self.assertFalse(np.allclose(a["post"],b["post"]))

    def test_scoring_and_calibration_isolation(self):
        def person(invert=False):
            return [dict(run=r,label=y,pre=[0.,0.,0.],post=[(-y if invert else y),0.,0.],
                         sequence=[0,i]) for r in mi.RUNS for i in range(4) for y in [-1,1]]
        train=[person() for _ in range(30)]
        test=[person(True) for _ in range(20)]
        a=mi.evaluate(train,test)
        self.assertEqual(a["models"]["post"]["balancedAccuracy"],0.)
        self.assertEqual(a["models"]["personal"]["balancedAccuracy"],1.)
        self.assertEqual(a["models"]["pre"]["balancedAccuracy"],.5)
        for p in test:
            for r in p:
                if r["run"]==12:
                    r["label"]*=-1
        b=mi.evaluate(train,test)
        self.assertEqual(b["models"]["personal"]["balancedAccuracy"],0.)
        self.assertEqual(b["models"]["frozen"]["balancedAccuracy"],1.)

    def test_evidence_and_signal_accounting(self):
        js=(ROOT/"web/lib/motor-imagery-evidence.mjs").read_text()
        report=json.loads(js.split("export const evidence = ")[1].strip().rstrip(";"))
        for module,key in [(mi,"scriptSha256"),(controls,"controlsSha256")]:
            self.assertEqual(report[key],hashlib.sha256(Path(module.__file__).read_bytes()).hexdigest())
        audit=report["audit"]
        self.assertEqual(report["train"]+report["test"]+audit["excluded"],109)
        self.assertEqual(audit["cues"]-audit["amplitude"]-audit["timing"]-audit["excludedTrials"],
                         report["trainTrials"]+report["testTrials"])
        for k in ("post","pre","sequence"):
            m=report["models"][k]
            self.assertEqual(np.sum(m["confusion"]),report["testTrials"])
            self.assertEqual(m["above"]+m["below"]+m["tied"],report["test"])
        self.assertEqual(report["exploratory"]["amendment"],controls.AMENDMENT)
