"""Generated controls for cross-night routing. Never open participant data."""
from hashlib import sha256
import io
import math
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_routing as study


def fixture(epochs=103, extra=2):
    n = 4
    records = 3*epochs+extra
    header = bytearray(b" "*(256*(1+n)))

    def put(offset, value, width=8):
        header[offset:offset+width] = str(value).ljust(width).encode("ascii")

    put(0, 0)
    put(168, "12.12.1214.00.00", 16)
    put(184, len(header))
    put(236, records)
    put(244, 10)
    put(252, n, 4)
    for i, label in enumerate(study.edf.LABELS):
        put(256+16*i, label, 16)
        for key, value in ((96, "uV"), (104, -400), (112, 400), (120, -32768), (128, 32767)):
            put(256+n*key+8*i, value)
    for i, width in enumerate((1000, 1000, 1000, 7)):
        put(256+n*216+8*i, width)
    t = np.arange(1000*records, dtype=np.int64)
    data = np.zeros((records, 3007), dtype="<i2")
    data[:, :1000] = ((3*t+5*t**2) % 65536-32768).reshape(-1, 1000)
    data[:, 1000:2000] = ((11*t+7*t**2) % 65536-32768).reshape(-1, 1000)
    data[:3, :1000] = 2
    data[9:12, 1000:2000] = 3
    return bytes(header)+data.tobytes(), bytes(header[:256])


class RoutingReaderTest(unittest.TestCase):
    def test_integer_lags_are_exact_across_record_seams_and_extremes(self):
        x = np.empty((2, 2, 3000), dtype=np.int16)
        x[0, 0] = np.tile([-32768, 32767], 1500)
        x[0, 1] = np.arange(-1500, 1500)
        x[1, 0] = np.repeat([-99, 250, -3000], 1000)
        x[1, 1] = 11
        got = study.energy(x)
        self.assertEqual(got[0, 0, 0], 2999*65535**2)
        for i in range(2):
            for j in range(2):
                data = list(map(int, x[i, j]))
                for k, lag in enumerate([1, 10, 50]):
                    self.assertEqual(got[i, j, k], sum((a-b)**2 for a, b in zip(data[lag:], data)))
        with self.assertRaises(study.edf.Stop):
            study.energy(x.astype(float))

    def test_affine_calibration_and_joint_exclusion(self):
        block = np.tile(np.arange(3000, dtype=np.int16), (102, 2, 1))
        block[:, 1] = 4*block[:, 1]-654
        block[0, 0] = 22
        block[1, 1, :] = np.tile([11, 2], 1500)
        features, kept = study.coordinates(study.energy(block))
        self.assertEqual(kept, 100)
        self.assertEqual(features[0], features[1])
        self.assertAlmostEqual(features[0][0], math.log(1/100))
        self.assertAlmostEqual(features[0][1], math.log(100/2500))
        with self.assertRaises(study.edf.Stop):
            study.coordinates(study.energy(block[:-1]))

    def test_python_and_independent_child_agree_on_the_same_bytes(self):
        raw, hypno = fixture()
        with tempfile.TemporaryDirectory() as root:
            p = Path(root).resolve()/"generated.edf"
            p.write_bytes(raw)
            with p.open("rb") as file:
                proof, values, valid = study.measure(file, io.BytesIO(hypno))
            node = shutil.which("node")
            self.assertTrue(node)
            self.assertEqual(proof, study.javascript(node, p, sha256(raw).hexdigest()))
            self.assertEqual((valid, len(values), proof["epochs"], proof["tailSeconds"]), (101, 2, 103, 20))
            with self.assertRaises(study.edf.Stop):
                study.javascript(node, p, "0"*64)
            with p.open("rb") as file, self.assertRaises(study.edf.Stop):
                study.measure(file, io.BytesIO(b"x"*256))

    def test_stop_before_scoring_if_reader_or_digital_source_changes(self):
        raw, label = fixture()
        with tempfile.TemporaryDirectory() as root:
            root = Path(root).resolve()
            pair = (sha256(raw).hexdigest(), sha256(label).hexdigest())
            paths = [root/name for name in pair]
            for path, data in zip(paths, [raw, label]):
                path.write_bytes(data)
            initial = {p:study.edf.stamp(p.lstat()) for p in paths}
            with patch.object(study, "javascript", return_value={"epochs":103, "tailSeconds":20, "sumsSha256":"0"*64}):
                with self.assertRaisesRegex(study.edf.Stop, "sums-disagree"):
                    study.read_night("node", root, initial, pair)
            paths[0].write_bytes(raw[:-1]+b"x")
            with self.assertRaisesRegex(study.edf.Stop, "input-change"):
                study.read_night("node", root, initial, pair)
            initial[paths[0]] = study.edf.stamp(paths[0].lstat())
            with self.assertRaisesRegex(study.edf.Stop, "release-digest"):
                study.read_night("node", root, initial, pair)

    def test_implementation_pins_and_commit(self):
        self.assertEqual(study.PLAN, "f4889eb9cba72c05778dd5c12c81716210ca733d")
        self.assertEqual(set(study.sources()), set(study.LOCKS) | {"scripts/sleep_routing.py"})


if __name__ == "__main__":
    unittest.main()
