"""Artificial clocks, cues and GDF headers only. No network access."""
import io
from pathlib import Path
import struct
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import dreyer_cues as cues
import gdf_duplicate_check as gdf


def generated(types, sample=0):
    header = bytearray(8448)
    header[:8] = b"GDF 1.25"
    struct.pack_into("<Q",header,184,len(header))
    struct.pack_into("<qIIH",header,236,64,1,512,32)
    struct.pack_into("<32i",header,256+216*32,*([1]*32))
    struct.pack_into("<32i",header,256+220*32,*([17]*32))
    tail = struct.pack("<II3I3H",1,3,1,2,3,*types)
    data = header+bytes([sample])*(64*256)+tail
    return gdf.inspect(io.BytesIO(data),len(data))


class CueChecks(unittest.TestCase):
    def test_valid_clock_and_mapping(self):
        text = "\t".join(cues.COLUMNS)+"\n"
        text += "".join(f"{10*i}\t5.0\t{['left','right'][i%2]}_hand\t{1+i%2}\t{5120*i}\n"
                        for i in range(40))
        self.assertEqual(cues.labels(text), [0,1]*20)
        for bad in [text.replace("left_hand","right_hand"),text.replace("5.0\t","nan\t"),
                    text.replace("\n10\t","\n4\t"),text.replace("sample","id")]:
            with self.assertRaises(ValueError):
                cues.labels(bad)
        with self.assertRaises(ValueError):
            cues.verified({"x":text})

    def test_rule_reset_and_held_person_exclusion(self):
        rows = [(0,1,[1,1,0,0]),(1,1,[0,1,0,1]),(2,1,[1,1,1,0]),(0,2,[0,1])]
        p = cues.predict(rows)
        self.assertEqual(p[0][-1],[[0,0,0,0],[0,0,0,1],[0,0,0,0],[0,1,0,0]])
        self.assertEqual(p[3][-1][0],[0,1])
        self.assertEqual(p[3][-1][1],[0,1])
        rows[0] = (0,1,[0,0,1,1])
        self.assertEqual(cues.predict(rows)[0][-1][3],p[0][-1][3])

    def test_duplicate_signal_and_opposite_codes_are_distinct(self):
        a = generated([768,769,770])
        b = generated([768,770,769])
        c = generated([768,770,769],sample=1)
        result = gdf.aggregate([a,b,c])
        self.assertEqual(result["repeatedSignalGroups"],1)
        self.assertEqual(result["alignedCueComparisons"],2)
        self.assertEqual(result["conflictingCues"],2)
        self.assertEqual(result["conflictingLabelPairs"],1)
        self.assertEqual(gdf.aggregate([a,(a[0],[(3,769)])])["differentTimingPairs"],1)
        with self.assertRaises(ValueError):
            gdf.inspect(io.BytesIO(b"broken"),6)
