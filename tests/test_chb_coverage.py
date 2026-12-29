"""Technical-coverage audit tests. These construct files locally and never request recordings."""
from copy import deepcopy
from dataclasses import replace
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import chb_coverage as audit
from chb_signal_source import Record


def rec(i, event=False):
    digest = sha256(str(i).encode()).hexdigest()
    return Record("generated-private-" + str(i), digest, "f"*64 if event else None, 600,
                  ((2, 4),) if event else (), 7, False)


def edf(labels=("F7-T7","T7-P7","P7-O1","F8-T8","F3-C3","F3-C3"), seconds=600,
        reserved=b"", samples=256):
    def field(n, width):
        return str(n).encode("ascii").ljust(width)
    count = len(labels)
    return (b"0       " + b"PRIVATE".ljust(176) + field((1+count)*256,8) + reserved.ljust(44)
            + field(seconds,8)+field(1,8)+field(count,4) +
            b"".join(field(x,16) for x in labels)+b" "*(count*200)+field(samples,8)*count+
            b" "*(32*count)+bytes(512*count*seconds))


def marker(t=2, delay=2):
    # WFDB codes 32 and 33, one start and one stop, with 256 ticks per second.
    return ((32*1024+256*t).to_bytes(2,"little")+
            (33*1024+256*delay).to_bytes(2,"little")+bytes(2))


def fetch(record,binary):
    def retrieve(path, digest, file):
        raw = binary if path.endswith(".seizures") else edf()
        file.write(raw)
        file.seek(0)
        return len(raw)
    with patch.object(audit.original, "download", side_effect=retrieve):
        return audit.retrieve(record,"fixed")


def small_frame():
    good, absent, negative = rec(1,True),rec(2,True),rec(3)
    row = lambda fp: dict(summary=dict(seconds=600,readySeconds=520),metrics=dict(falseAlarms=fp,alarms=fp))
    rows = {good.digest:row(2), negative.digest:row(1)}
    extra = {absent.digest:dict(seconds=600)}
    review = dict(frame=dict(events=2), counts=dict(all=dict(files=2,events=1,seconds=1200)),
                  exposure=dict(readySeconds=1040),
                  endpoints=dict(falseAlarmsPerHour=None,negativeFalseAlarmsPerHour=dict(pooled=6.)))
    return (good,absent,negative),rows,extra,review


class TechnicalChecks(unittest.TestCase):
    def test_short_signal_set_requires_two_reader_agreement(self):
        record = rec(1)
        raw = edf()
        header = audit.dimensions(BytesIO(raw),len(raw),record)
        self.assertEqual(header,dict(seconds=600,bytes=len(raw),channels=6,distinct=4))
        self.assertNotIn("PRIVATE",str(header))
        for body in (raw[:-1],edf(reserved=b"EDF+D"),edf(samples=255),edf(seconds=661),
                     edf(labels=audit.CHANNELS[:6]),edf(labels=audit.CHANNELS[:5])):
            with self.assertRaises(ValueError):
                audit.dimensions(BytesIO(body),len(body),record)
        with patch.object(audit,"parse_header",return_value=True),self.assertRaisesRegex(ValueError,"disagree"):
            audit.dimensions(BytesIO(raw),len(raw),record)
        with patch.object(audit,"parse_header",side_effect=ValueError("other issue")),self.assertRaisesRegex(ValueError,"Unexpected"):
            audit.dimensions(BytesIO(raw),len(raw),record)

    def test_markers_must_bind_to_summary_and_stop(self):
        record = rec(2,True)
        row = fetch(record,marker())
        self.assertEqual(row["timing"],dict(markerDifferences=0,maximumMarkerShiftSamples=0))
        self.assertNotIn("generated",str(row))
        for value in (marker(0,2),marker()[:-1],marker()+marker(),b""):
            with self.assertRaises(ValueError):
                fetch(record,value)
        with self.assertRaises(ValueError):
            audit.check_header(row,replace(record,events=((4,601),)),"fixed")
        with self.assertRaises(ValueError):
            audit.check_header(row,record,"new calibration")

    def test_header_folder_is_exclusive_to_unscored_keys(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            r = rec(3)
            row = fetch(r,b"")
            path = root/(r.digest+".json")
            audit.original.save(path,row)
            self.assertEqual(audit.headers(root,(r,),"fixed"),{r.digest:row})
            for keys in [(),(r,r),(rec(2),)]:
                with self.assertRaises(ValueError):
                    audit.headers(root,keys,"fixed")
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                audit.headers(root,(r,),"fixed")

    def test_header_fields_are_bounded(self):
        r = rec(3)
        row = fetch(r,b"")
        for key,val in [("bytes",1),("seconds",True),("distinct",6),("channels",65),("private","data"),
                        ("timing",dict(markerDifferences=1,maximumMarkerShiftSamples=1))]:
            bad = deepcopy(row)
            bad[key] = val
            with self.assertRaises(ValueError):
                audit.check_header(bad,r,"fixed")

    def test_full_technical_timing_does_not_complete_waveform_analysis(self):
        records,rows,extra,summary = small_frame()
        cov = audit.coverage(records,rows,extra,summary)
        self.assertEqual(cov["overall"]["arithmeticLimits"],[6,6+2*90])
        self.assertEqual(cov["overall"]["additionalAlarmCap"],90)
        self.assertEqual(cov["background"]["arithmeticLimits"],[6,6])
        self.assertEqual(cov["readyTimeFraction"],1040/1800)
        self.assertEqual(cov["scoredEventFraction"],.5)
        self.assertEqual(cov["confirmedMontageExclusions"],1)
        self.assertEqual(cov["unresolvedFiles"],0)
        self.assertIsNone(summary["endpoints"]["falseAlarmsPerHour"])
        summary["endpoints"]["falseAlarmsPerHour"]=dict(pooled=6)
        with self.assertRaises(ValueError):
            audit.coverage(records,rows,extra,summary)

    def test_missing_clock_suppresses_only_affected_strata(self):
        records,rows,extra,summary = small_frame()
        cov = audit.coverage(records,rows,{},summary)
        self.assertEqual(cov["unresolvedFiles"],1)
        self.assertTrue(all(cov[k] is None for k in ["overall","totalObservedSeconds","scoredTimeFraction","readyTimeFraction"]))
        self.assertEqual(cov["background"]["arithmeticLimits"],[6,6])
        with self.assertRaises(ValueError):
            audit.coverage(records,rows,{**extra,records[0].digest:dict(seconds=600)},summary)
        with self.assertRaises(ValueError):
            audit.coverage(records+(records[1],),rows,extra,summary)
        summary["exposure"]["readySeconds"] += 1
        with self.assertRaises(ValueError):
            audit.coverage(records,rows,extra,summary)

    def test_complete_coverage_recovers_both_rates_and_caps(self):
        records,rows,_,summary = small_frame()
        records = records[0],records[2]
        summary["frame"]["events"] = 1
        summary["endpoints"]["falseAlarmsPerHour"] = dict(pooled=9)
        self.assertEqual(audit.coverage(records,rows,{},summary)["overall"]["arithmeticLimits"],[9,9])
        summary["endpoints"]["negativeFalseAlarmsPerHour"]["pooled"]=7
        with self.assertRaises(ValueError):
            audit.coverage(records,rows,{},summary)
        self.assertEqual([audit.capacity(t) for t in (60,63,64,69,70,14460)],[0,0,1,1,2,2400])
        for invalid in (0,59,14461,67.,True):
            with self.assertRaises(ValueError):
                audit.capacity(invalid)


if __name__=="__main__":
    unittest.main()
