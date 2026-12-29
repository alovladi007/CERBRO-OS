"""Synthetic study-level checks for calibration and full-person resampling."""
from dataclasses import replace
from hashlib import sha256
import json
import math
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import chb_signal as run
import chb_signal_report as analysis
from chb_signal import np
from chb_signal_source import Record


def controls():
    records = []
    for positive in (False,True):
        for person in range(22):
            events = ((10,20),(50,60)) if positive and person%5==0 else ((80,90),) if positive else ()
            digest = sha256(str((person,positive)).encode()).hexdigest()
            records.append(Record("sensitive.edf",digest,"f"*64 if events else None,
                                  3600+person*10,events,person,person<7))
    return sorted(records,key=lambda r:(not r.development,bool(r.events) if r.development else False,r.person))


def generated_processing(root,rec,threshold,progress):
    n = rec.seconds
    summary = dict(bytes=4096+n*512*8,seconds=n,channels=8,samples=n*8*256,
                   summarySeconds=n,clockShiftSeconds=0,qualitySeconds=n-20,readySeconds=n-75,
                   warmupSeconds=60,unreadyAfterWarmup=15,checkedChannelSeconds=math.ceil(n/64)*8)
    if rec.development and not rec.events:
        if threshold is not None:
            raise AssertionError("Unexpected threshold")
        metrics = None
        calibration = 1.5+rec.person
    else:
        if threshold != 4.5:
            raise AssertionError("Missing frozen lock")
        calibration = None
        spans = [[78,83]] if rec.person%2 else []
        metrics = run.pair_events(rec.events,spans)
    return dict(summary=summary,calibration=calibration,metrics=metrics,
                timing=dict(markerDifferences=0,maximumMarkerShiftSamples=0))


class Analysis(unittest.TestCase):
    def test_restart_only_complete_report_and_exposure_denominator(self):
        records = controls()
        with TemporaryDirectory() as tmp, patch("builtins.print"), patch.object(run,"selection",return_value=records), \
                patch.object(run,"process",side_effect=generated_processing) as process, \
                patch.object(run,"identity",return_value={"method":"synthetic"}):
            root = Path(tmp)
            self.assertIsNone(run.study(None,root,True,limit=7))
            self.assertTrue((root/"threshold.json").exists())
            with self.assertRaises(ValueError):
                run.study(None,root)
            result = run.study(None,root,True)
            self.assertEqual(process.call_count,44)
            self.assertEqual(result,run.study(None,root))
            report = analysis.report(*result)
            self.assertEqual(report["threshold"],4.5)
            self.assertEqual(report["checks"]["evaluationChecks"],30)
            self.assertEqual(report["checks"]["independentEventChecks"],37)
            self.assertEqual(report["coverage"]["samples"],sum(r.seconds for r in records)*256*8)
            self.assertNotIn("sensitive",json.dumps(report))
            self.assertNotIn(records[1].digest,json.dumps(report))
            self.assertNotIn("latencies",json.dumps(report))
            summary = report["evaluation"]
            self.assertEqual(summary["events"],18)
            self.assertEqual(summary["alarms"],16)
            self.assertEqual(summary["matched"],7)
            self.assertEqual(summary["missed"],11)
            self.assertEqual(summary["latencySeconds"],dict(median=-2,min=-2,max=-2,early=7))
            self.assertEqual(summary["background"]["falseAlarms"],8)
            self.assertEqual(summary["exposure"]["warmupSeconds"],1800)
            self.assertEqual(summary["exposure"]["unreadyAfterWarmup"],450)
            self.assertAlmostEqual(summary["sensitivity"],7/18)
            self.assertAlmostEqual(summary["meanParticipantSensitivity"],7/15)
            self.assertAlmostEqual(summary["falseAlarmsPerHour"],9*3600/sum(r.seconds for r in records[14:]))
            self.assertAlmostEqual(summary["background"]["falseAlarmsPerHour"],8*3600/
                                   sum(r.seconds for r in records[14:] if not r.events))
            self.assertEqual(report["development"]["positiveOnly"]["alarms"],3)
            with self.assertRaises(ValueError):
                analysis.report(records,result[1][:-1],result[2])
            bad = records.copy()
            bad[-1] = replace(bad[-1],person=7)
            with self.assertRaises(ValueError):
                analysis.report(bad,*result[1:])
            with patch.object(run,"identity",return_value={"method":"different"}),self.assertRaises(ValueError):
                run.study(None,root,True)
            self.assertEqual(process.call_count,44)

    def test_pair_resampling_matches_scalar_reference(self):
        counts = [(i%3,2+(i%4),i*7,3060+i*30) for i in range(15)]
        intervals = analysis.uncertainty(counts)
        random = np.random.Generator(np.random.PCG64(189256))
        rows = [[],[],[]]
        for sample in random.integers(0,15,size=(10_000,15)):
            pairs = [counts[i] for i in sample]
            a,b,c,d = (sum(column) for column in zip(*pairs))
            rows[0].append(a/b)
            rows[1].append(sum(m/e for m,e,_,_ in pairs)/15)
            rows[2].append(c*3600/d)
        for key,row in zip(("sensitivity","meanParticipantSensitivity","falseAlarmsPerHour"),rows):
            ordered = sorted(row)
            for q,value in zip((.025,.975),intervals[key]):
                position = q*9999
                low = int(position)
                expected = ordered[low]+(position-low)*(ordered[low+1]-ordered[low])
                self.assertAlmostEqual(value,expected)
        with self.assertRaises(ValueError):
            analysis.uncertainty(counts[:-1])

    def test_empty_latency_and_precision_are_undefined(self):
        summary = analysis.event_summary([dict(metrics=run.pair_events([(1,2)],[]),
                                               summary={"seconds":60})])
        self.assertIsNone(summary["precision"])
        self.assertEqual(summary["sensitivity"],0)
        self.assertEqual(summary["latencySeconds"],{"early":0,"median":None,"max":None,"min":None})


if __name__=="__main__":
    unittest.main()
