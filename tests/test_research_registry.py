import datetime as dt
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from research_registry import register, verify, database, check_report

class IntegrityTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name) / "private"
        self.folder.mkdir(mode=0o700)
        self.db = self.folder / "registry.sqlite"
        self.key = bytes.fromhex("0123456789abcdef" * 4)
        self.review = dict(schema="cerebro-openneuro-review-v1", repository="openneuro", accession="ds000001",
                           version="1.0.0", commit="a" * 40,
                           sourceUrl="https://openneuro.org/datasets/ds000001/versions/1.0.0",
                           license="CC0-1.0", publicSnapshot=True, privacyCleared=True,
                           commercialUseCleared=True, restrictions="none", purpose="local-processing",
                           processingCleared=True, permittedModalities=["eeg"], reviewer="synthetic-reviewer",
                           reviewedOn=dt.date.today().isoformat(), expiresOn=dt.date.today().isoformat())
        self.report = dict(schema="cerebro-public-bids-processing-v1", classification="public-reviewed",
                           scope="approved-local-aggregate-only", modality="eeg", dataset=dict(repository="openneuro",
                           accession="ds000001", version="1.0.0", commit="a"*40, license="CC0-1.0"),
                           review=dict(reviewer="synthetic-reviewer", date=dt.date.today().isoformat(),
                           expires=dt.date.today().isoformat()), method="cerbro-bids-descriptive-v1", inputFiles=1,
                           validatorExecutableSha256="b" * 64, inputContentSetSha256="c"*64, resultsSha256="d"*64,
                           aggregateResults=dict(fileCount=1, descriptors=dict(channels=dict(mean=2, n=1))))

    def test_append_only_hmac_chain_and_detect_corruption(self):
        with patch.dict(os.environ, {"CEREBRO_DEPLOYMENT_PLANE": "commercial"}):
            self.assertEqual(register(self.db, self.report, self.review, self.key)["events"], 1)
            self.assertEqual(register(self.db, self.report, self.review, self.key)["events"], 2)
        with database(self.db) as con:
            self.assertEqual(verify(con, self.key)["events"], 2)
            with self.assertRaises(sqlite3.DatabaseError):
                con.execute("UPDATE audit SET event='evil' WHERE seq=1")
            con.execute("DROP TRIGGER audit_no_update")
            con.execute("UPDATE audit SET event='evil' WHERE seq=1")
            con.commit()
            with self.assertRaises(ValueError):
                verify(con, self.key)

    def test_refuse_arbitrary_or_restricted_data(self):
        for k,v in [('classification','restricted'),('schema','other'),('inputFiles',17),('modality','pet')]:
            with self.subTest(field=k), self.assertRaises(ValueError):
                check_report({**self.report,k:v},self.review)
        with self.assertRaises(ValueError):
            check_report({**self.report,'dataset':{**self.report['dataset'],'repository':'bdsp'}},self.review)
        with patch.dict(os.environ,{"CEREBRO_DEPLOYMENT_PLANE":"research"}):
            with self.assertRaises(ValueError):
                check_report(self.report,self.review)

    def test_heldout_results_require_review_and_bind_split_fingerprint(self):
        heldout = {
            "schema": "cerebro-bids-subject-split-v2",
            "method": "keyed-dataset-wide-subject-group-60-20-20-v2",
            "datasetCommit": "a" * 40,
            "modality": "eeg",
            "assignmentHmacSha256": "e" * 64,
            "counts": {
                "train": {"subjects": 6, "files": 12},
                "validation": {"subjects": 2, "files": 4},
                "test": {"subjects": 2, "files": 4},
            },
        }
        data = {**self.report, "partition": "test", "splitManifest": heldout}
        with self.assertRaises(ValueError):
            check_report(data, self.review)
        reviewed = {**self.review, "benchmarkCleared": True}
        event = check_report(data, reviewed)
        self.assertEqual(event["partition"], "test")
        self.assertEqual(event["splitFingerprint"], "e" * 64)
        self.assertNotIn("sub-", str(event))
        with self.assertRaises(ValueError):
            check_report({**data, "splitManifest": {**heldout, "datasetCommit": "b" * 40}}, reviewed)
        with self.assertRaises(ValueError):
            check_report({**data, "inputFiles": 5}, reviewed)
        with self.assertRaises(ValueError):
            check_report({**data, "partition": "unknown"}, reviewed)
        with self.assertRaises(ValueError):
            check_report({**self.report, "splitManifest": heldout}, reviewed)

    def test_private_storage_required(self):
        self.folder.chmod(0o755)
        with self.assertRaises(ValueError):
            register(self.db,self.report,self.review,self.key)

if __name__ == '__main__':
    unittest.main()
