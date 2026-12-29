"""Generated table tests plus optional local replay of published metadata."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import pediatric_coverage as pc


def roster():
    # Generated values. One repeat crosses age bands, and one case starts at adulthood.
    body = [f"chb{i:02}\tX\t{5 if i==1 else 18 if i==2 else 12 if i==21 else 6}" for i in range(1,24)]
    return ("Case\tGender\tAge (years)\n"+"\n".join(body)).encode()


class PediatricCoverage(unittest.TestCase):
    def test_repeat_uses_first_age_and_excludes_adult_entry(self):
        bands = pc.age_bands(roster())
        self.assertEqual(len(bands),21)
        self.assertNotIn("chb21",bands)
        self.assertNotIn("chb02",bands)
        self.assertEqual(bands["chb01"],pc.BANDS[0])
        result=pc.aggregate(bands,{k:[30, None] for k in bands})
        self.assertEqual(result[0],dict(band=pc.BANDS[0],withheld=True))
        self.assertEqual(result[1]["withClocks"],20)
        self.assertEqual(result[1]["listed"],40)

    def test_inconsistent_or_modified_metadata_is_rejected(self):
        for changed in [roster().replace(b"chb02",b"chb01"),roster().replace(b"\t5",b"\tNaN"),
                        roster().replace(b"\t12",b"\t1")]:
            with self.assertRaises(ValueError):
                pc.age_bands(changed)
        with tempfile.TemporaryDirectory() as tmp:
            cache=Path(tmp)
            (cache/"SUBJECT-INFO").write_bytes(b"0"*284)
            with self.assertRaises(ValueError):
                pc.verified_roster(cache,False)

    @unittest.skipUnless(os.getenv("CHB_ANNOTATIONS_DIR") and
        (Path(os.getenv("CHB_ANNOTATIONS_DIR",""))/"SUBJECT-INFO").is_file(), "optional public age metadata")
    def test_real_release_with_person_grouping(self):
        result=pc.audit(os.environ["CHB_ANNOTATIONS_DIR"])
        js=(ROOT/"web/lib/pediatric-review.mjs").read_text()
        raw=js.split("export const PEDIATRIC_INDEX = Object.freeze(")[1].split(");")[0]
        self.assertEqual(result,json.loads(raw))
        self.assertEqual(sum(r["people"] for r in result["bands"]),19)
        self.assertEqual(result["sourceBytes"],193620)
        self.assertNotIn(".edf",raw)
