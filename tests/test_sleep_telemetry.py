import sys
from pathlib import Path
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_telemetry as transfer


class Telemetry(unittest.TestCase):
    def test_frame_boundaries_and_partial_tail(self):
        header = bytearray(b" "*1280)
        header[184:192] = b"1280    "
        header[236:256] = b"8       10      4   "
        offset = 256+216*4
        header[offset:offset+32] = b"1000    1000    1000    10      "
        values = np.arange(8*3010,dtype="<i2").reshape(8,-1)
        raw = bytes(header)+values.tobytes()
        packed, extra = transfer.reblock(raw)
        self.assertEqual(extra,20)
        blocks = np.frombuffer(packed,dtype="<i2",offset=1280).reshape(2,9030)
        for i in range(2):
            for k in range(3):
                np.testing.assert_array_equal(blocks[i,k*3000:(k+1)*3000],
                    values[3*i:3*i+3,k*1000:(k+1)*1000].reshape(-1))
            np.testing.assert_array_equal(blocks[i,9000:],values[3*i:3*i+3,-10:].reshape(-1))
        for bad in (raw[:-2],raw+b"xx",raw.replace(b"10      4",b"20      4")):
            with self.assertRaises(ValueError):
                transfer.reblock(bad)

    def test_paired_person_resampling_and_mismatch(self):
        tables = {k:np.zeros((22,5,5),dtype=np.int64) for k in transfer.linear.GROUPS}
        joint = np.zeros((22,5,4),dtype=np.int64)
        for i in range(5):
            joint[:,i,:]=[3,2,1,4]
            for k in tables:
                n = 5 if k=="combined" else 4
                tables[k][:,i,i] = n
                tables[k][:,i,(i+1)%5] = 10-n
        report = transfer.report(tables,joint)
        self.assertEqual(report["paired"]["people"],22)
        self.assertAlmostEqual(report["paired"]["personMeanChange"]["value"],.1)
        self.assertAlmostEqual(report["models"]["combined"]["balanced"],.5)
        joint[0,0,0]+=1
        with self.assertRaises(ValueError):
            transfer.report(tables,joint)
