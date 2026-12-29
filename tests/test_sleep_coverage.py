"""Generated examples, mathematical controls and committed public totals only."""
from collections import defaultdict
from copy import deepcopy
from fractions import Fraction
from hashlib import sha256
from io import BytesIO
from itertools import product
import json
from pathlib import Path
import sys
from unittest.mock import patch
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_coverage as study


CLOCK = b"01.01.9012.34.56"


def put(buf, offset, value, width=8):
    raw = str(value).encode("ascii")
    assert len(raw) <= width
    buf[offset:offset+width] = raw.ljust(width)


def hypnogram(entries):
    payload = b"+0\x14\x14\0"
    for onset, duration, tag in entries:
        name = "Movement time" if tag == "M" else "Sleep stage "+tag
        payload += f"+{onset}\x15{duration}\x14{name}\x14\x00".encode()
    payload += bytes(len(payload)%2)
    header = bytearray(b" "*512)
    header[168:184] = CLOCK
    for start, value in ((184, 512), (192, "EDF+C"), (236, 1), (252, 1), (472, len(payload)//2)):
        put(header, start, value, 4 if start == 252 else 8)
    put(header, 256, "EDF Annotations", 16)
    return bytes(header)+payload


def recording():
    # Four epochs plus two tail records, with a low-rate fourth channel.
    header = bytearray(b" "*1280)
    header[168:184] = CLOCK
    for start, value in ((0, 0), (184, len(header)), (236, 14), (244, 10), (252, 4)):
        put(header, start, value, 4 if start == 252 else 8)
    for j, name in enumerate((*study.LEADS, "other")):
        gain = [.5, 1, 2, 10][j]
        put(header, 256+16*j, name, 16)
        for col, value in ((96, "uV" if j < 3 else "mV"), (104, -100*gain+7), (112, 1000*gain+7),
                           (120, -100), (128, 1000), (216, 1000 if j < 3 else 2)):
            put(header, 256+4*col+8*j, value)
    samples = np.zeros((14,3002), dtype="<i2")
    samples[:,3000:] = [-32000,32000]
    for i, spans in enumerate(((2,1000,500), (0,0,0), (1,2,501), (2,3,5))):
        samples[3*i+2, [999,1999,2999]] = spans
    return bytes(header)+samples.tobytes()


class CoverageTests(unittest.TestCase):
    def test_native_stride_calibration_tail_and_label_priority(self):
        raw = recording()
        ann = hypnogram([(0,30,"W"), (30,30,"M"), (60,30,"4"), (90,60,"?")])
        counts, audit, hist = study.read_night(BytesIO(raw), len(raw), ann)
        self.assertEqual(counts.sum(axis=0).tolist(), [1,1])
        self.assertEqual((counts[0,0],counts[3,1]), (1,1))
        self.assertEqual(audit.tolist(), [4,1,1,1,20])
        self.assertEqual(study.pattern(hist[0])["masks"], [2,0,0,0,0,1,0,1])
        rated = study.pattern(hist[1])
        self.assertEqual(rated["masks"], [1,0,0,0,0,1,0,0])
        self.assertEqual(rated["low"], [1,0,0])
        self.assertEqual(rated["high"], [0,0,1])
        self.assertEqual(rated["both"], 1)

    def test_uncovered_movement_deep_merge_and_boundary_clipping(self):
        ann = hypnogram([(30,30,"M"), (60,30,"3"), (90,30,"4"), (120,90,"R")])
        self.assertEqual(study.labels(ann,5).tolist(), [-1,-2,3,3,4])
        for entries in ([(1,30,"2")], [(0,40,"2")], [(0,60,"R"), (30,30,"W")],
                        [(0,30,"X")], [(0,0,"1")], [(0,30,"?")]):
            with self.assertRaises(ValueError):
                study.labels(hypnogram(entries), 5)
        with self.assertRaises(ValueError):
            study.labels(ann[:-1], 5)

    def test_inclusive_thresholds_signed_extremes_and_channel_states(self):
        low, high = 1-1e-9, 1000+1e-9
        values = np.array([np.nextafter(low,0), low, 1, 1000, high, np.nextafter(high,np.inf)])
        self.assertEqual(study.classify(values).tolist(), [-1,0,0,0,0,1])
        records = np.zeros((1,3,3,1000), dtype="<i2")
        records[0,0,0,0] = -32768
        records[0,2,0,-1] = 32767
        records[0,1,1,-2] = 50
        self.assertEqual(study.channel_states(records, np.ones(3), np.zeros(3)).tolist(), [[1,0,-1]])
        all_states = np.array(list(product((-1,0,1), repeat=3)))
        pattern = study.pattern(study.masks(all_states))
        self.assertEqual(pattern["masks"], [1,2,2,4,2,4,4,8])
        self.assertEqual(pattern["low"], [9]*3)
        self.assertEqual(pattern["high"], [9]*3)
        self.assertEqual((pattern["eegOnly"],pattern["eogOnly"],pattern["both"]), (8,2,16))

    def test_fail_closed_for_layout_and_clocks(self):
        raw = recording()
        ann = hypnogram([(0,120,"2")])
        for at, value in [(168, "bad"),(192, "EDF+D"),(244, 30),(256, "other"),
                          (256+96*4, "mV"), (256+216*4, 999), (256+128*4, -100), (256+104*4, "nan")]:
            altered = bytearray(raw)
            put(altered, at, value)
            with self.assertRaises(ValueError):
                study.read_night(BytesIO(altered), len(raw), ann)
        with self.assertRaises(ValueError):
            study.read_night(BytesIO(raw[:-1]), len(raw)-1, ann)

    def test_all_small_allocations_match_direct_assignment(self):
        weights = [Fraction(1,3), Fraction(-2,5), Fraction(1,3)]
        capacity = [2,1,2]
        brute = defaultdict(list)
        for labels in product((-1,0,1), repeat=5):
            value = sum(labels[j]*weights[i] for j,i in enumerate([0,0,1,2,2]))
            brute[labels.count(1), labels.count(-1)].append(value)
        for key, values in brute.items():
            self.assertEqual(study.capacity_range(weights,capacity,*key), (min(values),max(values)))
        with self.assertRaisesRegex(ValueError, "capacity"):
            study.capacity_range(weights, capacity, 4, 2)

    def test_person_outer_bounds_unequal_support_and_impossible_margins(self):
        people = np.array([[[2,1]], [[3,0]]], dtype=np.int64)
        paired = dict(people=2, stages=[dict(corrected=2,lost=0,bothCorrect=2,bothWrong=1)],
                      personMeanChange=dict(value=5/12))
        bounds = study.outer_bounds(people, paired)
        self.assertEqual(bounds["directRetainedTerm"], [1/3,1/3])
        self.assertEqual(bounds["allRatedOuterBounds"], [1/6,.5])
        self.assertEqual(bounds["meanExcludedShare"], 1/6)
        row = study.agreement(paired["stages"][0], 1)
        self.assertEqual(row["gain"]["allRatedBounds"], [1/6,3/6])
        self.assertEqual(row["eeg"]["allRatedBounds"], [2/6,3/6])
        self.assertEqual(row["combined"]["allRatedBounds"], [4/6,5/6])
        paired["personMeanChange"]["value"] = .75
        with self.assertRaisesRegex(ValueError, "mean"):
            study.outer_bounds(people, paired)

    def test_stage_and_recurrence_controls(self):
        counts = np.ones((22,2,5,2), dtype=np.int64)
        counts[:,:,:,1] = 0
        counts[0,:,:,1] = 1
        counts[1,0,:,1] = 1
        tv, loss, recur, stage = study.coverage(counts)
        self.assertEqual(tv["value"], 0)
        self.assertEqual(loss["value"], 3/47)
        self.assertEqual(recur["both"], 1)
        self.assertEqual(recur["exactlyOne"], 1)
        self.assertEqual(recur["neither"], 20)
        self.assertEqual(recur["matchedMinimum"]["value"], .5/22)
        self.assertEqual(recur["mismatchedMinimum"]["value"], .5/462)
        self.assertEqual([x["value"] for x in stage], [3/47]*5)
        counts[0,:,:,1] = 0
        counts[1,0,1:,1] = 0
        with patch.object(study, "DRAWS", 50):
            tv, _, _, _ = study.coverage(counts)
        self.assertAlmostEqual(tv["value"], 45/221-1/5)

    def test_copied_codes_are_never_mismatches(self):
        people = np.ones((3,5,2), dtype=np.int64)
        cross = np.diag([.2,.3,.4])
        actual = study.resample(people, cross, np.array([[0,1,1]], dtype=np.int64))
        self.assertEqual(actual[0,3], 0)
        self.assertAlmostEqual(actual[0,2], .8/3)
        with self.assertRaisesRegex(ValueError, "mismatched"):
            study.resample(people,cross,np.array([[2,2,2]], dtype=np.int64))

    def test_missing_stage_support_and_nights_stop(self):
        counts = np.zeros((22,2,5,2), dtype=np.int64)
        held = counts.reshape(44,5,2)
        for j, total in enumerate(study.SUPPORT):
            q, r = divmod(total,44)
            held[:,j,0] = q
            held[:r,j,0] += 1
        held[1,0,0] += held[0,0,0]
        held[0,0,0] = 0
        held[:,0,1] = 64
        held[:40,0,1] += 1
        study.check_support(counts)
        for bad in [counts[:-1], counts.astype(float), counts[:,:1]]:
            with self.assertRaises(ValueError):
                study.check_support(bad)
        held[2,0,0] += held[1,0,0]
        held[1,0,0] = 0
        with self.assertRaisesRegex(ValueError, "support"):
            study.check_support(counts)

    def test_committed_source_and_stale_paired_counts(self):
        self.assertEqual(study.pins(), sha256(Path(study.__file__).read_bytes()).hexdigest())
        source, paired = study.references()
        self.assertEqual(paired["windows"], 39835)
        for key in ("lost","corrected","bothWrong","bothCorrect"):
            scope = deepcopy(source["scopes"]["full"])
            scope["paired"]["stages"][0][key] += 1
            with self.assertRaises(ValueError):
                study.validate_margins(scope)
        stale = deepcopy(source["scopes"]["full"])
        stale["paired"]["personMeanChange"]["value"] += .00001
        with self.assertRaises(ValueError):
            study.validate_margins(stale)
        with patch.object(study, "MANIFEST", "a"*64), self.assertRaisesRegex(ValueError,"drift"):
            study.pins()

    def test_synthetic_capacities_through_all_group_calculations(self):
        # Deliberately artificial slot totals constrained only by public margins.
        _, paired = study.references()
        counts = np.zeros((22,2,5,2), dtype=np.int64)
        held = counts.reshape(44,5,2)
        for stage, total in enumerate(study.SUPPORT):
            size, remainder = divmod(total,66)
            held[:22,stage,0] = size
            held[22:,stage,0] = 2*size
            held[-1,stage,0] += remainder
        held[1,0,0] += held[0,0,0]
        held[0,0,0] = 0
        held[:,2,1] = 64
        held[:40,2,1] += 1
        with patch.object(study, "DRAWS", 127):
            result = study.summarize(counts, paired)
        self.assertEqual(len(result["stageResults"]), 5)
        self.assertEqual(result["netDeficitToCancel"]["count"], 644)
        self.assertEqual(result["pooledAgreement"]["combined"]["correct"], 30185)
        low, high = result["equalPersonGain"]["allRatedOuterBounds"]
        self.assertLess(low, high)
        payload = json.dumps(result, allow_nan=False)
        self.assertNotRegex(payload, r"ST7|[.]edf|[0-9a-f]{64}|labels|indices")
        self.assertLess(len(payload), 16000)


if __name__ == "__main__":
    unittest.main()
