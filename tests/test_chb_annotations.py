import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import chb_annotations as chb

SAMPLE = """Data Sampling Rate: 256 Hz
File Name: chb99_10.edf
File Start Time: 23:30:00
File End Time: 24:30:00
Number of Seizures in File: 2
Seizure 1 Start Time: 2 seconds
Seizure 1 End Time: 7 seconds
Seizure 2 Start Time: 99 seconds
Seizure 2 End Time: 103 seconds
File Name: chb99_11.edf
Number of Seizures in File: 0
"""


class AnnotationAudit(unittest.TestCase):
    def test_elapsed_clocks_and_missing_duration(self):
        rows = list(chb.rows(SAMPLE.encode()))
        self.assertEqual(rows[0][1:],(3600,[(2,7),(99,103)],False))
        self.assertEqual(rows[1][1:],(None,[],False))
        flagged = list(chb.rows(SAMPLE.replace("2 End","1 End").encode()))
        self.assertTrue(flagged[0][-1])

    def test_reject_unpaired_marks_out_of_bounds_or_duplicate_index(self):
        for old,new in [("103 seconds","4000 seconds"),("99 seconds","6 seconds"),
                        ("File: 2","File: 1"),("1 Start","1 End"),("23:30","23:61")]:
            with self.assertRaises(ValueError):
                list(chb.rows(SAMPLE.replace(old,new).encode()))
        with self.assertRaises(ValueError):
            chb.file_list(b"x\nx\n")

    def test_no_network_by_default_and_corrupt_cache_never_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(chb,"build_opener") as opener:
            cache = Path(tmp)
            with self.assertRaises(ValueError):
                chb.audit(cache)
            (cache/"SHA256SUMS.txt").write_bytes(b"broken")
            with self.assertRaises(ValueError):
                chb.audit(cache,True)
            with self.assertRaises(ValueError):
                chb.checked(cache,"other.edf","a"*64,True)
            opener.assert_not_called()
            self.assertEqual((cache/"SHA256SUMS.txt").read_bytes(),b"broken")

    @unittest.skipUnless(os.getenv("CHB_ANNOTATIONS_DIR"), "public summary cache optional")
    def test_real_release_matches_published_aggregate(self):
        report = chb.audit(os.environ["CHB_ANNOTATIONS_DIR"])
        js = (ROOT/"web/lib/event-review.mjs").read_text()
        raw = js.split("export const CHB_ANNOTATIONS = Object.freeze(")[1].split(");")[0]
        self.assertEqual(report,json.loads(raw))
        self.assertEqual(report["bytes"],193336)
        self.assertNotIn(".edf",raw)
