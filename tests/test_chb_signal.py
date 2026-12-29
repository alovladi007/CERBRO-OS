"""Generated controls only. Optional pinned metadata exercise via CHB_ANNOTATIONS_DIR."""
from dataclasses import replace
from hashlib import sha256
from io import BytesIO
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import chb_signal as run
import chb_signal_detector as detector
import chb_signal_fetch as fetch
import chb_signal_source as source
from chb_signal import np


def control_record(seconds,person=0,events=()):
    return source.Record("chb99/chb99_01.edf",sha256(str((person,events)).encode()).hexdigest(),
                         "c"*64 if events else None,seconds,events,person,person<7)


def field(value,width=8):
    return str(value).encode("ascii").ljust(width)


def fixture(samples,labels=detector.CHANNELS,hz=256,units="uV",reserved=""):
    seconds,channels,_ = samples.shape
    head = (field(0) + b" "*176 + field(256*(channels+1)) + field(reserved,44)
            +field(seconds)+field(1)+field(channels,4))
    cols = b"".join(field(label,16) for label in labels)
    for name,width in (("",80),(units,8),(-500,8),(500,8),(-1000,8),(1000,8),("",80),(hz,8),("",32)):
        cols += field(name,width)*channels
    return head+cols+samples.astype("<i2").tobytes()


def wave(n=100):
    return np.tile([-10,10],(n,8,128))


class Signal(unittest.TestCase):
    def test_native_digital_decoding_calibration_and_clock(self):
        samples = wave()
        samples[60:63] *= 4
        samples[70,:3] = 0
        samples[71,:3,130] = 1000
        samples[72,0,130] = -1000
        raw = fixture(samples,labels=tuple(name.lower() for name in detector.CHANNELS))
        rec = control_record(101)
        scores,c = detector.signal(BytesIO(raw),len(raw),rec)
        self.assertEqual((c["seconds"],c["clockShiftSeconds"],c["samples"],c["channels"]),(100,-1,204800,8))
        self.assertEqual((c["qualitySeconds"],c["readySeconds"],c["unreadyAfterWarmup"]),(98,38,2))
        self.assertTrue(np.isnan(scores[:60]).all())
        self.assertEqual(scores[60],4)
        self.assertAlmostEqual(scores[61],4*60/63)
        self.assertTrue(np.isnan(scores[70:72]).all())
        self.assertTrue(np.isfinite(scores[72]))
        self.assertEqual(detector.alarms(scores,3),[[63,68]])
        gain = detector.parse_header(BytesIO(raw),len(raw))[-1]
        np.testing.assert_array_equal(gain,np.full(8,0.5))

    def test_reject_shifted_truncated_discontinuous_or_incompatible(self):
        samples = wave()
        dup = ("F7-T7",)*4+detector.CHANNELS[4:]
        for raw in [fixture(samples,labels=dup),fixture(samples,hz=255),fixture(samples,units="mV"),
                    fixture(samples,reserved="EDF+D"),fixture(samples)[:-2],fixture(samples)+b"x",
                    fixture(wave(59)),fixture(wave(170))]:
            with self.assertRaises(ValueError):
                detector.signal(BytesIO(raw),len(raw),control_record(100))
        raw = fixture(samples)
        with self.assertRaises(ValueError):
            detector.signal(BytesIO(raw),len(raw),control_record(101,events=((95,101),)))

    def test_lookback_is_causal_and_uses_previous_sixty_seconds(self):
        stat = np.ones((160,8))
        valid = np.ones_like(stat,dtype=bool)
        valid[0:30] = False
        stat[60] = [2,3,7,4,9,8,1,5]
        prior = detector.scores_from_statistics(stat,valid)
        self.assertEqual(prior[60],7)
        stat[61:] = 300.
        after = detector.scores_from_statistics(stat,valid)
        np.testing.assert_array_equal(prior[:61],after[:61])
        self.assertAlmostEqual(after[121],1.)
        valid[30,:3] = False
        self.assertTrue(np.isnan(detector.scores_from_statistics(stat,valid)[60]))
        self.assertTrue(np.isnan(detector.scores_from_statistics(stat[:60],valid[:60])).all())

    def test_nearest_rank_and_frozen_floor(self):
        with self.assertRaises(ValueError):
            detector.percentile(np.full(299,2.))
        self.assertEqual(detector.percentile(np.r_[np.nan,np.arange(1.,401.)]),398.)
        records = [control_record(400,i) for i in range(7)]
        rows = [dict(calibration=x) for x in [2,3,1,1,1,2,1]]
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"lock.json"
            self.assertEqual(run.freeze(path,{},records,rows,True)["threshold"],1.5)
            self.assertEqual(run.freeze(path,{},records,rows,False)["threshold"],1.5)
            rows[1]["calibration"]+=1
            with self.assertRaises(ValueError):
                run.freeze(path,{},records,rows,True)
            records[2] = replace(records[2],development=False)
            with self.assertRaises(ValueError):
                run.freeze(Path(tmp)/"other.json",{},records,rows,True)

    def test_alarm_endpoint_touch_dropout_and_refractory_boundaries(self):
        def spans(s):
            return detector.alarms(np.array([2. if t=="h" else np.nan if t=="x" else 1. for t in s]),2.)
        self.assertEqual(spans("hhh"),[])
        self.assertEqual(spans("hhhh"),[[3,4]])
        self.assertEqual(spans("hhxhhll"),[])
        self.assertEqual(spans("hhhxxhhhllllll"),[[3,13]])
        self.assertEqual(spans("hhhxxxhhhllllll"),[[3,8],[9,14]])
        self.assertEqual(spans("hhhhhhhhllllll"),[[3,13]])

    def test_signed_delay_reused_span_and_touching_against_javascript(self):
        events = [(10,20),(20,25),(40,50),(57,62)]
        alarms = [[3,10],[18,23],[39,44],[52,57]]
        result = run.score(70,events,alarms)
        self.assertEqual(result,dict(events=4,alarms=4,matched=2,missed=2,falseAlarms=2,latencies=[8,-1]))
        self.assertEqual(run.score(70,[],[])["latencies"],[])


def word(code,offset=0):
    return (code*1024+offset).to_bytes(2,"little")


def skip(n):
    return word(59)+(n//65536).to_bytes(2,"little")+(n%65536).to_bytes(2,"little")


class Markers(unittest.TestCase):
    def test_pdp_order_pairing_and_tolerance(self):
        raw = skip(300*256)+word(32)+word(33,512)+word(32,256)+word(33,512)+word(0)
        self.assertEqual(source.binary_intervals(raw),[(76800,77312),(77568,78080)])
        actual = source.annotation_discrepancies(raw,[(299,302),(303,305)],305)
        self.assertEqual(actual,dict(markerDifferences=1,maximumMarkerShiftSamples=256))
        for events,seconds in [([(298,302),(303,305)],305), ([(300,302),(303,305)],304),
                               ([(300,302)],305)]:
            with self.assertRaises(ValueError):
                source.annotation_discrepancies(raw,events,seconds)

    def test_bad_markers_never_create_events(self):
        for raw in [b"",word(0),word(32)+word(33)+word(0),word(33)+word(0),word(32)+word(32),
                    word(32)+word(0),word(32)+word(33,26),word(59)+b"\x00",skip(2**32-1)+word(0),
                    word(32)+word(33,1)+word(0)+b"extra"]:
            with self.assertRaises(ValueError):
                source.binary_intervals(raw)

    @unittest.skipUnless(os.getenv("CHB_ANNOTATIONS_DIR"),"optional pinned text cache")
    def test_pinned_selection_and_person_independence(self):
        records = source.selection(os.environ["CHB_ANNOTATIONS_DIR"])
        self.assertEqual([len(records),sum(r.seconds for r in records),sum(len(r.events) for r in records)],
                         [44,239887,24])
        group = lambda r: "chb01" if r.path[:5]=="chb21" else r.path[:5]
        self.assertTrue({group(r) for r in records[:14]}.isdisjoint({group(r) for r in records[14:]}))
        self.assertTrue(all(r.development and not r.events for r in records[:7]))
        for i in range(22):
            pair = [r for r in records if r.person==i]
            self.assertEqual(len({group(r) for r in pair}),1)
            self.assertEqual([bool(r.events) for r in pair],[False,True])


class Response(BytesIO):
    status=206

    def __init__(self,start,bytes_,size):
        super().__init__(bytes_)
        self.headers = {"Content-Length":str(size-start),"Content-Range":f"bytes {start}-{size-1}/{size}"}


class Scripted:
    def __init__(self,*parts):
        self.parts = iter(parts)
        self.ranges = []

    def open(self,req,timeout):
        self.ranges.append(req.get_header("Range"))
        part = next(self.parts)
        if isinstance(part,Exception):
            raise part
        return part


class Transport(unittest.TestCase):
    path="chb99/chb99_01.edf"
    digest=sha256(b"abcdef").hexdigest()

    def test_resume_only_after_verified_range_and_offset(self):
        output = BytesIO()
        client = Scripted(Response(0,b"abc",6),OSError("timeout"),Response(3,b"def",6))
        with patch.object(fetch,"sleep",lambda _:None):
            self.assertEqual(fetch.download(self.path,self.digest,output,opener=client),6)
        self.assertEqual(client.ranges[1:],["bytes=3-5"]*2)
        self.assertEqual(output.read(),b"abcdef")

    def test_wrong_offsets_lengths_and_digest_fail(self):
        for parts in [(Response(1,b"bcdef",6),),(Response(0,b"xxxxxx",6),),
                      (Response(0,b"ab",6),Response(2,b"cde",5)),(Response(0,b"ab",fetch.MAX_EDF+1),)]:
            with self.assertRaises(ValueError):
                fetch.download(self.path,self.digest,BytesIO(),opener=Scripted(*parts))
        for path in ["../private.edf","chb98/chb99_01.edf","https://other.test/x","chb99/../x"]:
            with self.assertRaises(ValueError):
                fetch.download(path,self.digest,BytesIO(),opener=Scripted())

    def test_receipts_tamper_protection_no_overwrite_and_private_lock(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            with run.workspace(root):
                with self.assertRaises(BlockingIOError),run.workspace(root):
                    self.fail()
                receipt = root/"check.json"
                run.save(receipt,dict(a=1))
                self.assertEqual(run.load(receipt),dict(a=1))
                with self.assertRaises(ValueError):
                    run.save(receipt,dict(a=2))
                receipt.write_bytes(receipt.read_bytes().replace(b'"a":1',b'"a":2'))
                with self.assertRaises(ValueError):
                    run.load(receipt)
                link = root/"link.json"
                link.symlink_to(receipt)
                with self.assertRaises(ValueError):
                    run.load(link)
            root.chmod(0o755)
            with self.assertRaises(ValueError),run.workspace(root):
                self.fail()


if __name__=="__main__":
    unittest.main()
