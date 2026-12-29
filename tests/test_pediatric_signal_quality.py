"""Generated private storage and signed-16 EEG only. No research data, network or external helper."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from hashlib import sha256
from io import StringIO
import itertools
import json
import math
import os
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import pediatric_signal_quality as quality


RULE = dict(schema=quality.POLICY, sampleRateHz=16, channels=3, quorum=2, nanovoltsPerCount=1000,
            minimumSpanUv=4, maximumSpanUv=10, maximumStepUv=2)
SIGNALS = {
    "pass": [0,2,4,2]*4,
    "flat": [2]*16,
    "step": [0,4,0,4]*4,
    "span": list(range(16)),
    "empty": [-32768]*16,
    "gap": [-32768]+[1]*15,
    "rail": [32767,32765,32763,32765]*4,
    "negative": [-32767,-32765,-32763,-32765]*4,
}
EMPTY = quality.EMPTY


def hash_bytes(data):
    return sha256(data).hexdigest()


def encoded(obj):
    return json.dumps(obj, sort_keys=True, allow_nan=False).encode("utf-8")


def frame(kinds, offset=0):
    values = [v + (offset if v != -32768 else 0) for samples in zip(*(SIGNALS[name] for name in kinds))
              for v in samples]
    return struct.pack("<48h", *values)


def generated_person(family, ages, numerator, denominator=10):
    return quality.Person(str(family), ages, 1, (denominator-numerator,0,0,numerator), EMPTY)


class SignalTests(unittest.TestCase):
    def test_all_three_channel_combinations_match_independent_scalar_reference(self):
        raw, observed = [], [0,0,0,0]
        for kinds in itertools.product(SIGNALS, repeat=3):
            channels = [SIGNALS[key] for key in kinds]
            complete = [x for x in channels if -32768 not in x]
            valid = [x for x in complete if min(x) > -32767 and max(x) < 32767 and 4 <= max(x)-min(x) <= 10
                     and all(abs(b-a) <= 2 for a,b in zip(x,x[1:]))]
            if all(v == -32768 for x in channels for v in x):
                observed[0] += 1
            elif len(complete) < 2:
                observed[1] += 1
            elif len(valid) < 2:
                observed[2] += 1
            else:
                observed[3] += 1
            raw.append(frame(kinds))
        self.assertTrue(all(x > 0 for x in observed))
        self.assertEqual(quality.classify(b"".join(raw),len(raw),RULE),tuple(observed))

    def test_scaling_is_exact_and_wide_differences_do_not_wrap(self):
        good = frame(["pass"]*3)
        self.assertEqual(quality.classify(good,1,RULE),(0,0,0,1))
        self.assertEqual(quality.classify(good,1,dict(RULE,nanovoltsPerCount=999)),(0,0,1,0))
        huge = struct.pack("<48h", *([-32766]*3+[32766]*3)*8)
        wide = quality.policy(dict(RULE,maximumSpanUv=1_000_000,maximumStepUv=1_000_000,nanovoltsPerCount=1_000_000))
        self.assertEqual(quality.classify(huge,1,wide),(0,0,1,0))
        for bad in (dict(RULE, minimumSpanUv=True),dict(RULE, maximumSpanUv=1),dict(RULE,quorum=4),
                    dict(RULE,minimumSpanUv=40,maximumSpanUv=40),dict(RULE,extra="removed")):
            with self.assertRaises(quality.Refused):
                quality.policy(bad)

    def test_chunk_boundaries_cannot_truncate_the_last_second(self):
        raw = frame(["pass"]*3)*5500 + frame(["flat"]*3)
        with TemporaryDirectory() as temp:
            name = hash_bytes(raw)
            path = Path(temp)/(name+".i16")
            path.write_bytes(raw)
            path.chmod(0o600)
            folder = os.open(temp, os.O_RDONLY|os.O_DIRECTORY)
            try:
                self.assertEqual(quality.recording(folder,name,5501,RULE,{}),(0,0,1,5500))
                with self.assertRaisesRegex(quality.Refused,"invalid-length"):
                    quality.recording(folder,name,5500,RULE,{})
            finally:
                os.close(folder)


class GroupTests(unittest.TestCase):
    def test_age_range_optimization_matches_all_combinations_with_optional_siblings(self):
        definite = [generated_person(i,(24,24),i) for i in range(10)]
        optional = [generated_person(i,(71,74),(3*i+4)%11) for i in range(5,15)]
        optional += [generated_person(5,None,0),generated_person(10,None,10)]
        estimates = []
        for subset in range(1<<len(optional)):
            groups = {}
            for p in definite + [p for i,p in enumerate(optional) if subset & (1<<i)]:
                groups.setdefault(p.family,[]).append(p.first[-1]/sum(p.first))
            estimates.append(sum(sum(v)/len(v) for v in groups.values())/len(groups))
        result = quality.summarize("0-5",definite+optional,(0,71))
        lower,upper = result["possibleAgeBounds"]
        self.assertLessEqual(lower,min(estimates)+1e-12)
        self.assertGreaterEqual(upper,max(estimates)-1e-12)
        self.assertLessEqual(min(estimates)-lower,.0010001)
        self.assertLessEqual(upper-max(estimates),.0010001)
        self.assertEqual(result["families"],10)
        self.assertAlmostEqual(result["familyPassOfPlanned"],.45)
        self.assertIsNone(quality.summarize("0-5",definite+optional[:9],(0,71))["possibleAgeBounds"])
        self.assertEqual(result,quality.summarize("0-5",optional[::-1]+definite[::-1],(0,71)))

    def test_ages_at_band_edges_transitions_and_unresolved_enrollment(self):
        for ages, expected in [((0,71),"0-5"),((72,143),"6-11"),((144,215),"12-17"),
                               ((71,72),quality.UNRESOLVED),((0,215),quality.UNRESOLVED),(None,quality.UNRESOLVED)]:
            self.assertEqual(generated_person(0,ages,4).band,expected)
        unknown = [generated_person(i,(71,72),10) for i in range(10)]
        adolescent = [generated_person(20+i,(155,170),0) for i in range(10)]
        self.assertIsNone(quality.summarize("12-17",unknown+adolescent,(144,215))["possibleAgeBounds"])
        self.assertEqual(quality.summarize(quality.UNRESOLVED,unknown,None)["familyPassOfPlanned"],1)
        for p in unknown:
            p.ages = None
        self.assertEqual(quality.summarize("12-17",unknown+adolescent,(144,215))["possibleAgeBounds"],[0,.5])

    def test_person_and_family_weighting_differ_from_pooled_duration(self):
        sample = [generated_person(i,(10,12),1,2) for i in range(10)]
        sample.append(generated_person(0,(12,12),1000,1000))
        report = quality.summarize("0-5",sample,(0,71))
        self.assertEqual(report["people"],11)
        self.assertEqual(report["families"],10)
        self.assertEqual(report["familyPassOfPlanned"],.525)
        self.assertEqual(report["timeBreakdown"]["pooledSeconds"],dict(planned=1020,recorded=1010,
                                                                       assessable=1010,passed=1010))
        self.assertEqual(report["timeBreakdown"]["pooledPassOfAssessable"],1)
        self.assertAlmostEqual(report["timeBreakdown"]["familyFractionsOfPlanned"]["absent"],.475)
        radius = math.sqrt(math.log(320)/20)
        self.assertEqual(report["simultaneous95"],[math.floor(1000*max(.525-radius,0))/1000,1])

    def test_private_cells_are_indistinguishable_from_empty_cells(self):
        members = [generated_person(i,(5,7),5) for i in range(9)]
        empty = quality.summarize("0-5",[],(0,71))
        self.assertEqual(empty,quality.summarize("0-5",members*100,(0,71)))
        self.assertEqual(empty,{"band":"0-5","withheld":True})
        members.append(generated_person(9,(5,7),6))
        members[0].first = (0,0,1,9)
        self.assertIsNone(quality.summarize("0-5",members,(0,71))["timeBreakdown"])
        for p in members:
            p.slots = 2
            p.later = (5,0,0,5)
        self.assertIsNotNone(quality.paired(members))
        self.assertIsNone(quality.paired(members+[generated_person(20,(12,12),1,2)]))
        self.assertIsNone(quality.paired(members[:-1]))
        absent = [generated_person(i,(0,0),0) for i in range(10)]
        self.assertIsNone(quality.summarize("0-5",absent,(0,71))["timeBreakdown"]["pooledPassOfAssessable"])


class PrivateBundleTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.root.chmod(0o700)
        self.pin = self.write("policy.json",encoded(RULE))
        self.data = dict(schema=quality.MANIFEST, policySha256=self.pin, heldOut=[], recordings=[],
                         development=[dict(person="SecretDev",family="SecretFam",signals=[hash_bytes(b"development")])])
        for i in range(10):
            code = f"Secret_P_{i}"
            self.data["heldOut"].append(dict(person=code,family=f"Secret_F_{i}",ageMonths=[10,10],
                                             plannedRecordings=3))
            raw = (frame(["empty"]*3)+frame(["gap","gap","pass"], i)+frame(["flat"]*3,i)+
                   frame(["pass","pass","flat"], i))
            repeat = frame(["pass"]*3,20+i)*2
            for index, (seconds, signal) in enumerate(((4,raw),(2,None),(2,repeat))):
                name = self.write(hash_bytes(signal)+".i16",signal) if signal else None
                self.data["recordings"].append(dict(key=f"Secret_R_{i}_{index}",person=code,index=index,
                                                     plannedSeconds=seconds,signalSha256=name))

    def write(self,name,data):
        f = self.root/name
        f.write_bytes(data)
        f.chmod(0o600)
        return hash_bytes(data)

    def run_review(self, raw=None):
        expected = self.write("manifest.json",encoded(self.data) if raw is None else raw)
        return quality.analyze(self.root,expected,self.pin)

    def test_repeat_appointments_and_absence_stay_in_the_denominator(self):
        report = self.run_review()
        first = report["bands"][0]
        self.assertEqual(first["recordings"],dict(planned=30, supplied=20, noFile=10))
        self.assertEqual(first["timeBreakdown"]["pooledSeconds"],dict(planned=80, recorded=50, assessable=40, passed=30))
        self.assertEqual(first["timeBreakdown"]["familyFractionsOfPlanned"],
                         dict(passed=.375, absent=.375, insufficientChannels=.125, failedQuality=.125))
        self.assertEqual(first["familyPassOfPlanned"],.375)
        self.assertEqual(first["pairedChange"]["laterMinusFirst"],.25)
        self.assertEqual(first["pairedChange"]["families"],10)
        self.assertTrue(all(group["withheld"] for group in report["bands"][1:]))
        for key in ("heldOut","recordings"):
            self.data[key].reverse()
        self.assertEqual(report,self.run_review())
        text = encoded(report).decode()
        for private in (self.pin,"Secret_",str(self.root),self.data["recordings"][0]["signalSha256"],"ageMonths"):
            self.assertNotIn(private,text)

    def test_overlap_duplicate_or_inconsistent_plans_stop_before_any_waveform(self):
        original = deepcopy(self.data)
        with patch.object(quality,"recording",side_effect=AssertionError("unexpected read")):
            for section,index,field,value in [
                ("heldOut",0,"person","secretdev"), ("heldOut",0,"family","secretfam"),
                ("heldOut",0,"family","n_A"), ("heldOut",0,"person","secret_p_1"),
                ("heldOut",0,"plannedRecordings",4), ("heldOut",0,"ageMonths",[216,216]),
                ("heldOut",0,"ageMonths",[12,11]), ("heldOut",0,"ageMonths",[True,10]),
                ("recordings",0,"person","secretdev"), ("recordings",0,"key","secret_r_1_0"),
                ("recordings",0,"index",1), ("recordings",0,"plannedSeconds",0),
                ("recordings",0,"signalSha256",hash_bytes(b"development")),
                ("recordings",1,"signalSha256",original["recordings"][0]["signalSha256"]),
                ("recordings",0,"signalSha256","../untrusted"),
            ]:
                self.data = deepcopy(original)
                self.data[section][index][field] = value
                with self.subTest(field=field), self.assertRaises(quality.Refused):
                    self.run_review()
            self.data = original
            self.data["recordings"].pop()
            with self.assertRaisesRegex(quality.Refused,"incomplete-schedule"):
                self.run_review()

    def test_policy_manifest_length_and_raw_digest_are_all_verified(self):
        pin = self.write("manifest.json",encoded(self.data))
        for m,p in ((pin,"a"*64),("f"*64,self.pin)):
            with self.assertRaisesRegex(quality.Refused,"digest-mismatch"):
                quality.analyze(self.root,m,p)
        self.data["policySha256"] = "f"*64
        with self.assertRaisesRegex(quality.Refused,"policy-mismatch"):
            self.run_review()
        self.data["policySha256"] = self.pin
        signal = self.root/(self.data["recordings"][0]["signalSha256"]+".i16")
        raw = signal.read_bytes()
        signal.write_bytes(raw[:-1])
        with self.assertRaisesRegex(quality.Refused,"invalid-length"):
            self.run_review()
        signal.write_bytes(raw[:-1]+b"X")
        with self.assertRaisesRegex(quality.Refused,"digest-mismatch"):
            self.run_review()

    def test_no_unexpected_schema_or_unsafe_file_alias(self):
        for raw in (b'{"schema":1,"schema":2}',b'{"ordinary":NaN}',encoded(dict(self.data,path="/wrong"))):
            with self.assertRaises(quality.Refused):
                self.run_review(raw)
        signal = self.root/(self.data["recordings"][0]["signalSha256"]+".i16")
        signal.chmod(0o644)
        with self.assertRaisesRegex(quality.Refused,"unsafe-storage"):
            self.run_review()
        signal.chmod(0o600)
        alias = self.root/"alias"
        os.link(signal,alias)
        with self.assertRaisesRegex(quality.Refused,"unsafe-storage"):
            self.run_review()
        signal.unlink()
        signal.symlink_to(alias)
        with self.assertRaises(OSError):
            self.run_review()

    def test_preflight_size_cap_and_late_source_drift(self):
        original = deepcopy(self.data)
        self.data["recordings"][0]["plannedSeconds"] = 86400
        with self.assertRaisesRegex(quality.Refused, "signal-budget"):
            quality.prepare(self.data, self.pin, dict(RULE,channels=64,sampleRateHz=1024))
        self.data = original
        real = quality.recording
        def change_earlier_file(folder, signal, seconds, rule, snapshots):
            if signal is None:
                file = self.root/(original["recordings"][0]["signalSha256"]+".i16")
                file.write_bytes(b"changed after read")
            return real(folder,signal,seconds,rule,snapshots)
        with patch.object(quality, "recording", side_effect=change_earlier_file), self.assertRaisesRegex(
                quality.Refused, "source-changed"):
            self.run_review()

    def test_sparse_file_statistic_and_all_missing_schedule(self):
        self.data["recordings"][1]["signalSha256"] = self.write(
            hash_bytes(b"\0"*192)+".i16", b"\0"*192)
        report = self.run_review()
        self.assertIsNone(report["bands"][0]["recordings"])
        for slot in self.data["recordings"]:
            slot["signalSha256"] = None
        first = self.run_review()["bands"][0]
        self.assertEqual(first["recordings"],dict(planned=30,supplied=0,noFile=30))
        self.assertEqual(first["familyPassOfPlanned"],0)
        self.assertIsNone(first["timeBreakdown"]["pooledPassOfAssessable"])

    def test_cli_errors_do_not_echo_private_input(self):
        for args in (["--unrecognized=SecretInput"],["SecretInput","--manifest-sha256","3"*64,"--policy-sha256",self.pin]):
            out = StringIO()
            with redirect_stderr(out), redirect_stdout(out):
                self.assertEqual(quality.main(args),1)
            result = json.loads(out.getvalue())
            self.assertEqual(set(result),{"status","reason"})
            self.assertEqual(result["status"],"refused")
            self.assertNotIn("SecretInput",out.getvalue())
            self.assertNotIn(self.pin,out.getvalue())


if __name__ == "__main__":
    unittest.main()
