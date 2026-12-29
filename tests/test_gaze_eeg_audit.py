"""Generated controls only. No participant recordings and no device identifiers."""
import copy
from hashlib import sha256
import io
import json
from math import pi, sin
import os
from pathlib import Path
from random import Random
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import gaze_eeg_audit as audit


def line(value):
    return (json.dumps(value, separators=(",", ":"), allow_nan=False)+"\n").encode()


def plan(n=20):
    people = []
    for i in range(n):
        schedule = [list(c) for c in audit.CELLS]*3
        Random(i).shuffle(schedule)
        people.append(dict(participant=f"p-{i:016x}", split="development" if i < 10 else "held",
                           schedule=schedule))
    return dict(schema=audit.SCHEMA, origin="generated-control", authorized=True,
                design=audit.DESIGN.copy(), reference="average", people=people)


def other_clock(t):
    return round(300_000+t*1.0001)


def sync(code):
    return dict(participant=code, pulses=[[t, other_clock(t)] for t in (0, 25_000_000, 51_000_000, 80_000_000)])


def trial(code, slot, cell, eeg_target=1):
    """Post-cue EEG generated from either the physical cue or instructed side. Gaze follows cue."""
    t = slot*4_000_000
    out = dict(participant=code, slot=slot, triggerUs=t)
    side = {"L": -1, "R": 1, "C": 0}
    for key, hz in (("eeg", 128), ("eye", 60)):
        convert = other_clock if key == "eye" else int
        samples = []
        for start in (-1_500_000, 500_000):
            for j in range(hz):
                at = convert(t+start+round(j*1e6/hz))
                if key == "eye":
                    a, b = (6*side[cell[1]] if start > 0 else 0), 0
                else:
                    delta = side[cell[eeg_target]] if start > 0 else 0
                    x = sin(2*pi*10*j/hz)
                    a, b = round((6+2*delta)*x, 6), round((6-2*delta)*x, 6)
                samples.append([at, a, b])
        out[key] = dict(participant=code, slot=slot, triggerUs=convert(t), samples=samples)
    return out


def fixture(n=20, missing=False, eeg_target=1):
    data = plan(n)
    raw = line(data)
    stream = io.BytesIO()
    stream.write(raw)
    for i, person in enumerate(data["people"]):
        code = person["participant"]
        stream.write(line(sync(code)))
        for j, cell in enumerate(person["schedule"], 1):
            row = trial(code, j, cell, eeg_target)
            if missing and i == 10 and cell == ["L", "L"]:
                row["eye"] = row["eeg"] = None
            if missing and 11 <= i < 16 and j == 1:
                row["eye"] = None
            stream.write(line(row))
    stream.seek(0)
    return stream, sha256(raw).hexdigest()


class GazeEEG(unittest.TestCase):
    def test_cue_only_can_appear_perfect_then_reverse_on_new_people(self):
        data, commitment = fixture()
        r = audit.review(data, "generated-control", commitment)
        self.assertTrue(r["generatedControl"])
        self.assertEqual(r["status"], "complete")
        self.assertEqual(r["support"]["held"]["analysisPairs"], 180)
        self.assertEqual(r["support"]["held"]["eligible"], 10)
        for item in r["instruction"].values():
            self.assertEqual(item["estimate"], .5)
            self.assertEqual(item["scheduledBounds"], [.5, .5])
        stress = r["alignedTraining"]
        for k in ("gaze", "eeg"):
            self.assertEqual(stress["aligned"][k]["estimate"], 1)
            self.assertEqual(stress["opposite"][k]["estimate"], 0)
            self.assertEqual(stress["central"][k]["estimate"], .5)
            self.assertEqual(stress["oppositeMinusAligned"][k]["participant95"], [-1., -1.])
            self.assertEqual(r["directionalCue"][k]["estimate"], 1)
        for k in ("preEEG", "preGaze"):
            self.assertEqual(r["directionalCue"][k]["estimate"], .5)
        raw = json.dumps(r, allow_nan=False)
        for value in ("p-000000", "pulses", "samples", "triggerUs", commitment):
            self.assertNotIn(value, raw)

    def test_separate_hand_signal_yields_incremental_accuracy_in_a_generated_private_file(self):
        data, digest = fixture(eeg_target=0)
        with TemporaryDirectory() as folder:
            file = Path(folder).resolve()/"synthetic.jsonl"
            file.write_bytes(data.getbuffer())
            file.chmod(0o600)
            r = audit.run(file, "generated-control", digest)
            with self.assertRaisesRegex(audit.Invalid, "source declaration"):
                audit.run(file, "operator-declared-local", digest)
        self.assertTrue(r["generatedControl"])
        self.assertEqual(r["acquisition"]["synchronization"], "passed")
        self.assertEqual(r["instruction"]["eeg"]["estimate"], 1)
        self.assertEqual(r["pairedChanges"]["combined-gaze"]["estimate"], .5)
        self.assertEqual(r["alignedTraining"]["opposite"]["eeg"]["estimate"], 1)
        self.assertEqual(r["alignedTraining"]["opposite"]["gaze"]["estimate"], 0)

    def test_instruction_signal_survives_a_flipped_visual_cue(self):
        person = {}
        code = "p-0123456789abcdef"
        for c in audit.CELLS:
            _, features, errors = audit.observe(trial(code, 1, c, eeg_target=0),
                                                code, 1, 0, audit.clock(sync(code), code))
            self.assertFalse(errors)
            person[c] = [features, features]
        # Algebra check on one generated pattern. No claims about independent acquisitions.
        trained = audit.fit([(2, person)], audit.CELLS, "combined", 0)
        aligned = audit.fit([(2, person)], audit.CONDITIONS["aligned"], "eeg", 0)
        for c in audit.CELLS:
            self.assertEqual(trained(person[c][0], None), audit.sign(c[0]))
            self.assertEqual(aligned(person[c][0], None), audit.sign(c[0]))

    def test_missing_pairs_count_once_and_whole_people_stay_in_the_bounds(self):
        data, commitment = fixture(21, missing=True)
        r = audit.review(data, "generated-control", commitment)
        h = r["support"]["held"]
        self.assertEqual((h["planned"], h["failedPairChecks"], h["completePairs"]), (198, 8, 190))
        self.assertEqual((h["eligible"], h["analysisPairs"], h["lostToPersonExclusion"]), (10, 175, 15))
        self.assertEqual(h["overlappingExclusions"]["noEye"], 8)
        self.assertIsNone(h["overlappingExclusions"]["noEEG"])
        self.assertEqual(sum(c["used"] for c in h["cells"]), 175)
        low, high = r["instruction"]["gaze"]["scheduledBounds"]
        self.assertAlmostEqual(high-low, 23/198)
        self.assertEqual(r["instruction"]["gaze"]["estimate"], .5)

    def test_insufficient_held_support_withholds_estimates(self):
        data, commitment = fixture(20, missing=True)
        r = audit.review(data, "generated-control", commitment)
        self.assertEqual(r["status"], "insufficient paired support")
        self.assertNotIn("instruction", r)
        self.assertNotIn("support", r)

    def test_cannot_duplicate_people_change_the_contract_or_substitute_eog(self):
        for change in ("participant", "balance", "origin", "authorization", "method", "identifier"):
            d = plan()
            p = d["people"]
            if change == "participant":
                p[-1]["participant"] = p[0]["participant"]
            if change == "balance":
                p[0]["schedule"] = [["R", "R"]]*18
            if change == "origin":
                d["origin"] = "operator-declared-local"
            if change == "authorization":
                d["authorized"] = 1
            if change == "method":
                d["design"]["eyeMethod"] = "EOG"
            if change == "identifier":
                p[-1]["name"] = "never-in-output"
            with self.subTest(change=change), self.assertRaises(audit.Invalid):
                audit.header(d, "generated-control")
        with self.assertRaisesRegex(audit.Invalid, "commitment"):
            audit.review(io.BytesIO(line(plan())), "generated-control", "0"*64)
        with self.assertRaisesRegex(audit.Invalid, "incomplete"):
            audit.review(io.BytesIO(line(plan())), "generated-control", sha256(line(plan())).hexdigest())
        with self.assertRaisesRegex(audit.Invalid, "Duplicate"):
            audit.parse(b'{"slot":1,"slot":1}')

    def test_invalid_alignment_or_trial_identity_aborts(self):
        key = "p-1234567890abcdef"
        pulses = sync(key)
        s = audit.clock(pulses, key)
        pulses["pulses"][1][1] += 5000
        with self.assertRaisesRegex(audit.Invalid, "residual"):
            audit.clock(pulses, key)
        pulses = sync(key)
        pulses["pulses"][-1][1] += 100_000
        with self.assertRaisesRegex(audit.Invalid, "drift"):
            audit.clock(pulses, key)
        good = trial(key, 1, ("R", "L"))
        for fault in ("swap", "slot", "trigger", "grid", "short", "nonfinite", "partial"):
            row = copy.deepcopy(good)
            if fault == "swap":
                row["eye"]["participant"] = "p-0000000000001234"
            if fault == "slot":
                row["eye"]["slot"] = True
            if fault == "trigger":
                row["eye"]["triggerUs"] += 5000
            if fault == "grid":
                row["eeg"]["samples"][20][0] += 2000
            if fault == "short":
                row["eeg"]["samples"].pop()
            if fault == "nonfinite":
                row["eye"]["samples"][10][2] = float("nan")
            if fault == "partial":
                row["eye"]["samples"][10][2] = None
            with self.subTest(fault=fault), self.assertRaises(audit.Invalid):
                audit.observe(row, key, 1, 0, s)
        with self.assertRaisesRegex(audit.Invalid, "Overlapping"):
            audit.observe(good, key, 1, 2_000_000, s)

    def test_coverage_limits_apply_to_each_window(self):
        key = "p-1234567890abcdef"
        s = audit.clock(sync(key), key)
        row = trial(key, 1, ("R", "L"))
        for i in range(6):
            row["eye"]["samples"][60+i][1:] = [None, None]
        self.assertFalse(audit.observe(row, key, 1, 0, s)[2])
        row["eye"]["samples"][66][1] = 50
        row["eeg"]["samples"][2][1:] = [None, None]
        _, result, errors = audit.observe(row, key, 1, 0, s)
        self.assertIsNone(result)
        self.assertEqual(errors, {"eyeCoverage", "eegMissing"})
        self.assertEqual(audit.eeg_features([(0, 0)]*128)[1], "eegAmplitude")

    def test_equal_people_even_with_unequal_trials_and_bootstrap_pairing(self):
        def person(value, n):
            return {c: [{"hit": value}]*n for c in audit.CELLS}
        held = [(20, person(1, 20)), (2, person(-1, 2))]
        draws = [(0, 0), (1, 1), (0, 1)]
        a, b = audit.panel(held, 2, audit.CELLS, 0, {
            "rule": lambda row, c: audit.sign(c[0])*row["hit"]}, draws)
        self.assertEqual(a["rule"]["estimate"], .5)
        self.assertEqual(b["rule"], [1., 0.])
        self.assertEqual(audit.difference(b["rule"], b["rule"], draws)["participant95"], [0., 0.])
        solved = audit.solve([[4., 1.], [1., 3.]], [9., 5.])
        self.assertAlmostEqual(solved[0], 2)
        self.assertAlmostEqual(solved[1], 1)

    def test_local_file_requires_private_parent_and_single_owned_link(self):
        with TemporaryDirectory() as folder:
            file = Path(folder).resolve()/"private.jsonl"
            file.write_bytes(line(plan()))
            file.chmod(0o644)
            with self.assertRaisesRegex(audit.Invalid, "Private"):
                audit.run(file, "generated-control", "0"*64)
            file.chmod(0o600)
            os.link(file, file.with_name("copy"))
            with self.assertRaisesRegex(audit.Invalid, "Unsafe"):
                audit.run(file, "generated-control", "0"*64)


if __name__ == "__main__":
    unittest.main()
