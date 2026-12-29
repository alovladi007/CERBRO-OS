"""Arithmetic, provenance and optional private replay checks for the published aggregate."""
from collections import Counter
from hashlib import sha256
import json
from math import ceil, floor
import os
from pathlib import Path
from statistics import median
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
RELEASE = ROOT/"docs/CHB-SIGNAL-RESULTS.json"
AGGREGATE_SHA = "f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976"


def digest(obj):
    raw = json.dumps(obj,sort_keys=True,separators=(",",":"),allow_nan=False).encode("ascii")
    return sha256(raw).hexdigest()


class PublicChecks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw = RELEASE.read_bytes()
        cls.report = json.loads(cls.raw)

    def test_public_aggregate_pins_and_no_private_intervals(self):
        r = self.report
        self.assertEqual(sha256(self.raw).hexdigest(),AGGREGATE_SHA)
        self.assertEqual(r["schema"],"cerbro-chb-signal-v1")
        self.assertEqual(r["protocolCommit"],"81acf226309d85a66d91bac45409483ab5f23a4d")
        self.assertEqual(r["protocolSha256"],sha256((ROOT/"docs/CHB-SIGNAL-PLAN.md").read_bytes()).hexdigest())
        self.assertEqual(r["manifestSha256"],"f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b")
        self.assertEqual(r["reportSha256"],sha256((ROOT/"scripts/chb_signal_report.py").read_bytes()).hexdigest())
        method = ["scripts/chb_annotations.py","scripts/chb_signal.py","scripts/chb_signal_source.py",
                  "scripts/chb_signal_detector.py","scripts/chb_signal_check.mjs","web/lib/event-review.mjs"]
        self.assertEqual(r["methodSha256"],digest({p:sha256((ROOT/p).read_bytes()).hexdigest() for p in method}))
        self.assertGreaterEqual(r["threshold"],1.5)
        self.assertEqual(r["checks"],dict(verifiedRecordings=44,verifiedBinaryAnnotations=22,
                         verifiedEventBoundaries=48,independentEventChecks=37,evaluationChecks=30))
        self.assertNotRegex(self.raw.decode(),r'(?i)chb\d\d|\.edf|"latencies"|"person"|"intervals"')

    def test_all_seconds_and_samples_reconcile(self):
        r = self.report
        total = r["coverage"]
        dev = r["development"]["exposure"]
        test = r["evaluation"]["exposure"]
        for key in ["bytes","files","samples","seconds","summarySeconds","qualitySeconds","readySeconds",
                    "unreadyAfterWarmup","warmupSeconds","markerDifferences","checkedChannelSeconds","clockDiscrepancies"]:
            self.assertEqual(total[key],dev[key]+test[key])
        for x,files,seconds in [(dev,14,85212),(test,30,154675),(total,44,239887)]:
            self.assertEqual((x["files"],x["summarySeconds"]),(files,seconds))
            self.assertLessEqual(abs(x["seconds"]-seconds),x["clockDiscrepancies"]*60)
            self.assertLessEqual(x["maximumClockShiftSeconds"],60)
            self.assertLessEqual(x["maximumMarkerShiftSamples"],256)
            self.assertEqual(x["warmupSeconds"],60*files)
            self.assertEqual(x["seconds"],x["readySeconds"]+x["warmupSeconds"]+x["unreadyAfterWarmup"])
            self.assertEqual(x["readyFraction"],x["readySeconds"]/x["seconds"])
            self.assertEqual(x["qualityFraction"],x["qualitySeconds"]/x["seconds"])
            self.assertTrue(0<=x["readySeconds"]<=x["qualitySeconds"]<=x["seconds"])
            self.assertTrue(6<=x["minimumChannels"]<=x["maximumChannels"]<=8)
            self.assertEqual(x["samples"]%256,0)
            self.assertTrue(x["minimumChannels"]*x["seconds"]<=x["samples"]//256<=x["maximumChannels"]*x["seconds"])

    def test_all_events_and_alarm_denominators(self):
        d = self.report["development"]
        e = self.report["evaluation"]
        self.assertEqual((d["people"],e["people"],d["calibrationFiles"]),(7,15,7))
        bg = e["background"]
        self.assertEqual(bg["files"],15)
        self.assertLessEqual(bg["falseAlarms"],e["falseAlarms"])
        for x,n in [(d["positiveOnly"],7),(e,17)]:
            self.assertEqual(x["events"],n)
            self.assertEqual(x["events"],x["matched"]+x["missed"])
            self.assertEqual(x["alarms"],x["matched"]+x["falseAlarms"])
            self.assertEqual(x["sensitivity"],x["matched"]/n)
            self.assertEqual(x["precision"],x["matched"]/x["alarms"] if x["alarms"] else None)
            delay = x["latencySeconds"]
            self.assertTrue(0<=delay["early"]<=x["matched"])
            if x["matched"]:
                self.assertTrue(delay["min"]<=delay["median"]<=delay["max"])
            else:
                self.assertEqual(delay,dict(min=None,max=None,median=None,early=0))
        for x,seconds in [(e,e["exposure"]["seconds"]),(bg,bg["seconds"])]:
            self.assertEqual(x["falseAlarmsPerHour"],3600*x["falseAlarms"]/seconds)
        self.assertEqual((e["uncertainty"]["seed"],e["uncertainty"]["draws"]),(189256,10000))

    @unittest.skipUnless(os.getenv("CHB_SIGNAL_DIR") and os.getenv("CHB_ANNOTATIONS_DIR"),
                         "optional private receipts and pinned public metadata")
    def test_private_receipts_reproduce_paired_draws(self):
        from chb_signal_source import selection
        import numpy as np
        cache = Path(os.environ["CHB_SIGNAL_DIR"]).resolve()
        self.assertFalse(cache.is_relative_to(ROOT))
        self.assertEqual(cache.stat().st_mode&0o077,0)

        def verified(name):
            path = cache/(name+".json")
            self.assertTrue(path.is_file() and not path.is_symlink() and path.stat().st_size<65536)
            wrapper = json.loads(path.read_bytes())
            self.assertEqual(wrapper["sha256"],digest(wrapper["value"]))
            return wrapper["value"]

        records = selection(os.environ["CHB_ANNOTATIONS_DIR"])
        data = [verified(rec.digest) for rec in records]
        self.assertEqual(self.report["receiptSetSha256"],digest(data))
        frozen = verified("threshold")
        self.assertEqual(frozen["calibrationSha256"],digest(data[:7]))
        kth = sorted(item["calibration"] for item in data[:7])[3]
        self.assertEqual(frozen["threshold"],max(kth,1.5))
        self.assertEqual(frozen["threshold"],self.report["threshold"])
        grouped = [Counter() for _ in range(15)]
        latencies = []
        for rec,row in zip(records,data):
            self.assertTrue(row["key"]["edf"]==rec.digest)
            self.assertTrue(row["key"]["annotation"]==rec.annotation)
            self.assertTrue(row["key"]["lock"]==(None if rec.development and not rec.events else digest(frozen)))
            if rec.development:
                continue
            m = row["metrics"]
            latencies.extend(m["latencies"])
            grouped[rec.person-7].update(files=1,events=len(rec.events),matched=m["matched"],
                                        false=m["alarms"]-m["matched"],seconds=row["summary"]["seconds"])
        actual = self.report["evaluation"]
        self.assertTrue(all(g["files"]==2 and g["events"]>=1 for g in grouped))
        self.assertEqual(actual["matched"],len(latencies))
        self.assertEqual(actual["latencySeconds"],dict(min=min(latencies,default=None),max=max(latencies,default=None),
                         median=median(latencies) if latencies else None,early=sum(t<0 for t in latencies)))
        self.assertEqual(actual["falseAlarms"],sum(g["false"] for g in grouped))

        def estimates(rows):
            sensitivity = sum(g["matched"] for g in rows)/sum(g["events"] for g in rows)
            personal = sum(g["matched"]/g["events"] for g in rows)/len(rows)
            false_rate = sum(g["false"] for g in rows)*3600/sum(g["seconds"] for g in rows)
            return sensitivity,personal,false_rate

        rng = np.random.Generator(np.random.PCG64(189256))
        draws = [estimates([grouped[i] for i in sample]) for sample in rng.integers(0,15,size=(10000,15))]
        for name,values,point in zip(("sensitivity","meanParticipantSensitivity","falseAlarmsPerHour"),
                                     zip(*draws),estimates(grouped)):
            self.assertAlmostEqual(actual[name],point)
            ordered = sorted(values)
            for p,bound in zip((.025,.975),actual["uncertainty"][name]):
                pos = (len(ordered)-1)*p
                a,b = floor(pos),ceil(pos)
                self.assertAlmostEqual(bound,ordered[a]+(ordered[b]-ordered[a])*(pos-a))


if __name__=="__main__":
    unittest.main()
