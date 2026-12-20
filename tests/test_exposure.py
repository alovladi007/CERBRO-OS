"""Artificial opaque identifiers only. Never use a participant manifest in tests."""
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import check_exposure as audit


def token(name):
    return sha256(name.encode()).hexdigest()


class Exposure(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.train = self.manifest("training","train","a")
        self.test = self.manifest("evaluation","test","b")

    def manifest(self,role,person,record,namespace="same",coverage="complete"):
        data = dict(schema="cerbro-exposure-v1",namespace=token(namespace),role=role,coverage=coverage,
                    records=[dict(person=token(person),recording=token(record))])
        p = self.root/role
        p.write_text(json.dumps(data))
        return p,sha256(p.read_bytes()).hexdigest()

    def test_unknown_pretraining_preserved_even_for_clean_local_partition(self):
        result = audit.run(self.train,self.test)
        self.assertEqual(result["probe"]["status"],"noListedOverlap")
        self.assertEqual(result["pretraining"]["status"],"unresolved")
        self.assertTrue(result["requiresReview"])
        for string in [token("train"),token("test"),token("a"),str(self.root),self.train[1]]:
            self.assertNotIn(string,json.dumps(result))

    def test_reused_person_detected_even_with_new_recording(self):
        self.assertEqual(audit.run(self.train,self.manifest("evaluation","train","b"))["probe"]["people"],
                         "present")

    def test_partial_coverage_or_cross_namespace_never_clears_exposure(self):
        for options in [dict(coverage="partial"),dict(namespace="other")]:
            pre = self.manifest("pretraining","another","c",**options)
            self.assertTrue(audit.run(self.train,self.test,pre)["requiresReview"])
            duplicate = self.manifest("pretraining","another","b",**options)
            self.assertEqual(audit.run(self.train,self.test,duplicate)["pretraining"]["status"],"overlap")
        clean = self.manifest("pretraining","another","c")
        self.assertFalse(audit.run(self.train,self.test,clean)["requiresReview"])

    def test_bad_hash_extra_fields_repeated_recordings_and_links_rejected(self):
        path,digest = self.train
        with self.assertRaises(ValueError):
            audit.run((path,token("wrong")),self.test)
        with self.assertRaises(ValueError):
            audit.run(self.test,self.train)
        link = self.root/"link"
        link.symlink_to(path)
        with self.assertRaises(ValueError):
            audit.run((link,digest),self.test)
        obj = json.loads(path.read_text())
        for broken in (dict(obj,extra=True), dict(obj,records=obj["records"]*2),dict(obj,coverage="partial")):
            path.write_text(json.dumps(broken))
            with self.assertRaises(ValueError):
                audit.run((path,sha256(path.read_bytes()).hexdigest()),self.test)
        with self.assertRaises(ValueError):
            audit.unique([("a",1),("a",2)])
