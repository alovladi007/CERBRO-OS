"""All fixtures manufactured locally; never use patient recordings in CI."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from bids_release_gate import validate_review, verify_snapshot, select_inputs, check_validator, run_pipeline
from bids_pipelines import eeg_descriptives, anat_descriptives, func_descriptives

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.DEVNULL).decode().strip()

class ApprovalGateTests(unittest.TestCase):
    def review(self, commit="a" * 40, **extra):
        data = dict(schema="cerebro-openneuro-review-v1", repository="openneuro", accession="ds000001",
                    version="1.0.0", commit=commit,
                    sourceUrl="https://openneuro.org/datasets/ds000001/versions/1.0.0", license="CC0-1.0",
                    publicSnapshot=True, privacyCleared=True, commercialUseCleared=True, restrictions="none",
                    purpose="local-processing", processingCleared=True, permittedModalities=["eeg", "anat", "func"],
                    reviewer="test-reviewer", reviewedOn="2026-12-11", expiresOn="2026-12-31")
        data.update(extra)
        return data

    def test_review_rejects_unauthorized_scope_and_incorrect_claims(self):
        for change in [dict(purpose="metadata-inventory"), dict(processingCleared=False),
                       dict(publicSnapshot=False), dict(commercialUseCleared=False), dict(privacyCleared=False),
                       dict(license="CC-BY-NC"), dict(restrictions="noncommercial"),
                       dict(permittedModalities=["anat"]), dict(permittedModalities="eeg"),
                       dict(repository="bdsp"), dict(sourceUrl="https://example.test/foo"),
                       dict(version="latest"), dict(commit="now"), dict(expiresOn="2026-11-01")]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                validate_review(self.review(**change), "eeg", dt.date(2026, 12, 12))
        self.assertEqual(validate_review(self.review(), "eeg", dt.date(2026, 12, 12))[0], "ds000001")
        with patch.dict(os.environ, {"CEREBRO_DEPLOYMENT_PLANE": "research"}):
            with self.assertRaises(ValueError):
                validate_review(self.review(), "eeg", dt.date(2026, 12, 12))

    def test_git_tag_and_checkout_locked_with_real_local_objects(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "dataset"
            root.mkdir()
            git(root, "init", "-q")
            git(root, "config", "user.email", "synthetic@example.invalid")
            git(root, "config", "user.name", "Synthetic")
            (root / "dataset_description.json").write_text(json.dumps({"Name": "Synthetic test", "BIDSVersion": "1.9.0", "License": "CC0"}))
            target = root / "sub-fictitious" / "eeg" / "sub-fictitious_task-rest_eeg.edf"
            target.parent.mkdir(parents=True)
            target.write_bytes(b"LOCAL-SYNTHETIC-EDF-NOT-A-RECORDING")
            git(root, "add", ".")
            git(root, "commit", "-qm", "Synthetic fixture")
            git(root, "tag", "1.0.0")
            commit = git(root, "rev-parse", "HEAD")
            review = self.review(commit)
            self.assertEqual(len(select_inputs(*verify_snapshot(root, review), "eeg", 1, 1024)), 1)
            validator = Path(tmp) / "validator"
            validator.write_text("#!/bin/sh\nexit 0\n")
            validator.chmod(0o700)
            digest = hashlib.sha256(validator.read_bytes()).hexdigest()
            self.assertEqual(check_validator(root, validator, digest), digest)
            with patch("bids_release_gate.read_and_measure", return_value={"channels": 2, "meanChannelRms": 0.5}):
                report = run_pipeline(root, review, validator, digest, "eeg")
            self.assertEqual(report["inputFiles"], 1)
            self.assertEqual(report["dataset"]["commit"], commit)
            self.assertNotIn("sub-fictitious", json.dumps(report))
            self.assertNotIn(str(root), json.dumps(report))
            with self.assertRaises(ValueError):
                check_validator(root, validator, "0" * 64)
            (root / "dataset_description.json").write_text("MUTATED")
            with self.assertRaises(ValueError):
                verify_snapshot(root, review)
            git(root, "add", "dataset_description.json")
            git(root, "commit", "-qm", "Mutate checkout")
            with self.assertRaises(ValueError):
                verify_snapshot(root, review)

    def test_deny_external_symlink(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "root"
            root.mkdir()
            outside = Path(tmp) / "outside.edf"
            outside.write_text("EXTERNAL")
            local = root / "sub-test" / "eeg" / "sub-test_task-rest_eeg.edf"
            local.parent.mkdir(parents=True)
            local.symlink_to(outside)
            with self.assertRaises(ValueError):
                select_inputs(root, {"sub-test/eeg/sub-test_task-rest_eeg.edf": ("120000", "a" * 40)}, "eeg", 1, 1024)

class NumericPipelinesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            import numpy
        except ImportError:
            raise unittest.SkipTest("NumPy is an explicitly pinned optional scientific dependency")

    def test_eeg_frequency_and_constant_signal(self):
        import numpy as np
        rate = 256
        time = np.arange(1024) / rate
        alpha = np.sin(2 * np.pi * 10 * time)
        result = eeg_descriptives(np.stack([alpha, np.zeros_like(alpha)]), rate)
        self.assertEqual(result["channels"], 2)
        self.assertAlmostEqual(result["meanChannelRms"], 1 / (2 ** 1.5), places=4)
        self.assertGreater(result["periodogramBandPower"]["alpha_8_13"], 0.2)
        self.assertLess(result["periodogramBandPower"]["delta_1_4"], 0.005)
        with self.assertRaises(ValueError):
            eeg_descriptives(np.array([[np.nan] * 256]), rate)

    def test_anatomical_intensity(self):
        import numpy as np
        result = anat_descriptives(np.array([0, 1, 0, 3, 0, 7, 0, 9]).reshape(2, 2, 2))
        self.assertEqual(result["voxels"], 8)
        self.assertEqual(result["positiveVoxelFraction"], 0.5)
        self.assertEqual(result["medianPositiveIntensity"], 5)

    def test_fmri_dvars(self):
        import numpy as np
        data = np.array([0, 1, 2, 3, 0, 1, 2, 3], dtype=float).reshape((1, 1, 2, 4))
        result = func_descriptives(data)
        self.assertEqual(result["frames"], 4)
        self.assertAlmostEqual(result["meanUnmaskedDVARS"], 1)
        with self.assertRaises(ValueError):
            func_descriptives(np.zeros((2, 2, 2, 1)))

if __name__ == "__main__":
    unittest.main()
