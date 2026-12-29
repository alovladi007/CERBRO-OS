"""Generated controls only. Real EEG stays outside the test suite and repository."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_reliability as study


def generated(rate=160, seconds=2):
    header = bytearray(b" " * (66 * 256))
    for start, value in [(0, "0"), (184, str(len(header))), (192, "EDF+C"),
                         (236, str(seconds)), (244, "1"), (252, "65")]:
        header[start:start+len(value)] = value.encode()

    def fields(column, width, values):
        for i, value in enumerate(values):
            start = 256 + 65 * column + i * width
            header[start:start+width] = str(value).ljust(width).encode()

    fields(0, 16, list(study.PICKS) + [f"X{i}" for i in range(54)] + ["EDF Annotations"])
    for c, v in [(96, "uV"), (104, -8092), (112, 8092), (120, -8092), (128, 8092)]:
        fields(c, 8, [v] * 64)
    fields(216, 8, [rate] * 64 + [32])
    payload = bytearray()
    for i in range(seconds):
        data = np.tile(np.arange(rate, dtype="<i2"), (64, 1))
        if i == 0:
            data[0] = 0
            data[1, 10] = 8092
            data[2, 0:2] = [-32768, 32767]
            data[3, 0:2] = [-150, 150]
        else:
            data[:] = 100
        payload.extend(data.tobytes())
        payload.extend((f"+{i}".encode() + b"\x14\x14").ljust(64, b"\0"))
    return bytes(header + payload)


class Reliability(unittest.TestCase):
    def test_inventory_and_native_rates(self):
        for rate in (128, 160):
            raw = generated(rate)
            recording = study.parse(raw)
            self.assertEqual(recording.digital.shape, (2, 64, rate))
            summary = study.quality(recording)
            self.assertEqual(summary["samples"], 128 * rate)
            self.assertEqual(summary["hz128Files"], int(rate == 128))
            self.assertEqual(summary["hz160Files"], int(rate == 160))
            self.assertEqual(summary["flatChannelSeconds"], 65)
            self.assertEqual(summary["allFlatSeconds"], 1)
            self.assertEqual(summary["largeChannelSeconds"], 3 if rate == 160 else 2)
            self.assertEqual(summary["railChannelSeconds"], 2)
            self.assertEqual(summary["railSamples"], 1)
            self.assertEqual(summary["outOfRangeSamples"], 2)
            self.assertEqual(summary["flaggedSeconds"], 2)
            self.assertEqual(summary["clockFailures"], 0)
            self.assertEqual(study.replay(recording, "0"*64), dict(skipped=1))

    def test_rejects_bad_layout_channel_units_and_calibration(self):
        raw = generated()
        for bad in (raw[:-1], raw + b"\0", raw.replace(b"EDF+C", b"EDF+D", 1),
                    raw.replace(b"FC3 ", b"C3  ", 1), raw.replace(b"uV", b"mV", 1),
                    raw.replace(b"-8092", b"-8090", 1), generated(100)):
            with self.assertRaises(ValueError):
                study.parse(bad)
        broken = study.parse(raw.replace(b"+1\x14\x14", b"+3\x14\x14", 1))
        self.assertFalse(broken.clock_ok)
        self.assertEqual(study.quality(broken)["clockFailures"], 1)

    def test_channel_routing_and_sign_of_delay(self):
        ref = np.random.default_rng(0).normal(size=(4, 640))
        copy = np.stack([ref[1], ref[0], np.roll(ref[2], 5), np.roll(ref[3], -8)])
        mapping = study.match(ref, copy * 1.05 + 3)
        self.assertEqual(mapping, [(1, 0), (0, 0), (2, 5), (3, -8)])
        np.testing.assert_array_equal(study.aligned(copy, mapping), ref[:, 8:-8])
        self.assertEqual(study.match(ref, ref), [(i, 0) for i in range(len(ref))])

    def test_abstain_on_ties_flat_inputs_collisions_and_low_scores(self):
        rng = np.random.default_rng(0)
        ref = rng.normal(size=(4, 640))
        candidate = np.stack([ref[0], ref[0], np.zeros(640), rng.normal(size=640)])
        self.assertEqual(study.match(ref, candidate), [None] * 4)
        self.assertEqual(study.match(candidate, candidate)[:3], [None] * 3)
        with self.assertRaises(ValueError):
            study.aligned(candidate, [None] * 4)
        candidate[0, 0] = np.nan
        with self.assertRaises(ValueError):
            study.match(ref, candidate)

    def test_seeded_replay_and_conditional_errors(self):
        original = study.parse(generated(128, 36))
        signals = np.random.default_rng(7).integers(-100, 101, original.digital.shape)
        record = study.Recording(original.names, signals, original.minimum, original.maximum, True)
        results = study.replay(record, "a"*64)
        self.assertEqual(study.replay(record, "a"*64), results)
        self.assertEqual(results["exactRecoveries"], 1)
        self.assertEqual(results["falseAlarms"], 0)
        self.assertLess(results["correctedError"], results["rawError"])
        counts = Counter(results)
        counts.update({"recordings": 1, "faultAbstentions": 1})
        report = study.summarize_replays(counts)
        self.assertEqual(report["correctedRecordings"], 1)
        self.assertEqual(report["correctedRmseUv"], round(results["correctedError"], 6))
        self.assertIsNone(study.summarize_replays(Counter())["correctedRmseUv"])

    def test_rejects_unlisted_paths(self):
        with self.assertRaises(ValueError):
            study.download("../S001R04.edf", "0" * 64)

    def test_download_never_replaces_private_data(self):
        name = "S001R04.edf"
        digest = sha256(b"abcde").hexdigest()
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with patch.object(study, "download", return_value=b"abcde") as operation:
                study.retrieve(root, name, digest)
                study.retrieve(root, name, digest)
                operation.assert_called_once()
                self.assertEqual([p.name for p in root.iterdir()], [name])
                (root/name).write_bytes(b"other")
                with self.assertRaises(ValueError):
                    study.retrieve(root, name, digest)
                self.assertEqual((root/name).read_bytes(), b"other")

    def test_scope_partition(self):
        runs = [i for values in study.GROUPS.values() for i in values]
        self.assertEqual(sorted(runs), list(range(1, 15)))
        self.assertEqual(len(study.source.IMAGERY), 109 * 3)
        self.assertEqual(len(study.motor_release.NAMES), 109 * 14)
