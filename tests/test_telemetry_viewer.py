"""Generated comparison gates. No private inputs."""
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import verify_telemetry_viewer as v
import sleep_viewer_pairs as pairs


class Checks(unittest.TestCase):
    def test_pinned_public_files(self):
        self.assertRegex(v.pins(),r"^[0-9a-f]{64}$")
        with self.assertRaises(ValueError):
            pairs.parse(b"an altered index")

    def test_separate_private_inputs(self):
        with TemporaryDirectory() as base:
            a=Path(base).resolve()
            b=a/"child"
            b.mkdir(mode=0o700)
            with self.assertRaises(v.AuditError):
                v.validate_roots(a,b)
            disk=b/"file"
            disk.write_bytes(b"a")
            self.assertEqual(len(v.stamps([disk])),1)
            link=b/"alias"
            link.symlink_to(disk)
            with self.assertRaises(v.AuditError):
                v.stamps([link])
            os.link(disk,b/"other")
            with self.assertRaises(v.AuditError):
                v.stamps([disk])

    def test_every_record_field_is_bound(self):
        expected=dict(sample="sample",meta="meta",epochs=45,tail=20,totals={"retained":4},support=[1,1,1,0,1],
                      features=[dict(i=i,values=[1.0]*36) for i in (3,4,8)])
        self.assertEqual(v.compare(expected,deepcopy(expected)),0)
        for key in expected:
            row=deepcopy(expected)
            if key=="features":
                row[key][-1]["i"]-=1
            else:
                row[key]=None
            with self.subTest(key=key), self.assertRaises(v.AuditError):
                v.compare(expected,row)
        for value in (1+1.2e-10, float("nan"),float("inf")):
            row=deepcopy(expected)
            row["features"][2]["values"][35]=value
            with self.assertRaises(v.AuditError):
                v.compare(expected,row)
        row=deepcopy(expected)
        row["features"][2]["values"][35]=1+1e-10
        self.assertGreater(v.compare(expected,row),0)


if __name__=="__main__":
    unittest.main()
