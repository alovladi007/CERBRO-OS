"""Independently generated, actual EDF and NIfTI binary fixtures; never real participants."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import nibabel as nib
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from bids_release_gate import run_pipeline
from bids_intake_manifest import build_manifest

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.DEVNULL).decode().strip()

def write_edf(path):
    """EDF with two typed channels: 10 Hz EEG (20 uV), 3 Hz EOG (80 uV)."""
    def f(value, width):
        return str(value).encode("ascii").ljust(width)
    rate = 256
    nrec = 4
    t = np.arange(rate * nrec) / rate
    signal = [20 * np.sin(2*np.pi*10*t), 80 * np.sin(2*np.pi*3*t)]
    samples = [np.rint((x + 100) / 200 * 65535 - 32768).astype("<i2") for x in signal]
    header = b"".join(f(v,w) for v,w in [("0",8),("Synthetic",80),("Fixture",80),
        ("01.01.00",8),("00.00.00",8),(768,8),("",44),(nrec,8),(1,8),(2,4)])
    fields = [(["EEG Fz","EOG E1"],16),(["",""],80),(["uV","uV"],8),
              ([-100,-100],8),([100,100],8),([-32768,-32768],8),
              ([32767,32767],8),(["",""],80),([rate,rate],8),(["",""],32)]
    header += b"".join(f(v,w) for vals,w in fields for v in vals)
    assert len(header) == 768
    path.write_bytes(header + b"".join(x[i*rate:(i+1)*rate].tobytes() for i in range(nrec) for x in samples))

class FormatQualification(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)/"dataset"
        self.root.mkdir()
        git(self.root, "init", "-q")
        git(self.root, "config", "user.email", "fixture@example.invalid")
        git(self.root, "config", "user.name", "Synthetic")
        (self.root/"dataset_description.json").write_text(json.dumps({"Name":"Synthetic","License":"CC0","BIDSVersion":"1.9.0"}))
        self.eeg = self.make_file("eeg", "task-rest_eeg.edf")
        write_edf(self.eeg)
        self.anat = self.make_file("anat", "T1w.nii.gz")
        nib.save(nib.Nifti1Image(np.array([0,1,0,3,0,7,0,9],dtype=np.float32).reshape(2,2,2),np.eye(4)), self.anat)
        self.func = self.make_file("func", "task-rest_bold.nii.gz")
        nib.save(nib.Nifti1Image(np.tile(np.arange(4,dtype=np.float32),2).reshape(1,1,2,4),np.eye(4)), self.func)
        git(self.root, "add", ".")
        git(self.root, "commit", "-qm", "Synthetic formats")
        git(self.root, "tag", "1.0.0")
        day = dt.date.today().isoformat()
        self.review = dict(schema="cerebro-openneuro-review-v1",repository="openneuro",accession="ds000001",
            version="1.0.0",commit=git(self.root,"rev-parse","HEAD"),sourceUrl="https://openneuro.org/datasets/ds000001/versions/1.0.0",
            license="CC0-1.0",publicSnapshot=True,privacyCleared=True,commercialUseCleared=True,restrictions="none",
            purpose="local-processing",processingCleared=True,permittedModalities=["eeg","anat","func"],
            reviewer="synthetic-test",reviewedOn=day,expiresOn=day)
        # Validator stub isolates parser integration; this is NOT BIDS compliance certification.
        self.validator = Path(self.tmp.name)/"test-validator"
        self.validator.write_text("#!/bin/sh\nexit 0\n")
        self.validator.chmod(0o700)
        self.vsha = hashlib.sha256(self.validator.read_bytes()).hexdigest()

    def make_file(self, modality, suffix):
        target = self.root/"sub-synthetic"/modality/("sub-synthetic_"+suffix)
        target.parent.mkdir(parents=True, exist_ok=True)
        return target

    def run_report(self, modality):
        return run_pipeline(self.root,self.review,self.validator,self.vsha,modality)

    def test_actual_edf_numeric_calibration_and_channel_type(self):
        report = self.run_report("eeg")
        d = report["aggregateResults"]["descriptors"]
        self.assertEqual(d["channels"]["mean"],1)
        self.assertEqual(d["samplesPerChannel"]["mean"],1024)
        self.assertEqual(d["sampleRateHz"]["mean"],256)
        self.assertAlmostEqual(d["meanChannelRms"]["mean"],20e-6/np.sqrt(2),delta=5e-9)
        self.assertAlmostEqual(d["periodogramBandPower.alpha_8_13"]["mean"],200e-12,delta=1e-13)
        self.assertNotIn("sub-synthetic",json.dumps(report))

    def test_actual_compressed_nifti_numerical_metrics(self):
        a = self.run_report("anat")["aggregateResults"]["descriptors"]
        f = self.run_report("func")["aggregateResults"]["descriptors"]
        self.assertEqual(a["voxels"]["mean"],8)
        self.assertEqual(a["positiveVoxelFraction"]["mean"],0.5)
        self.assertEqual(a["medianPositiveIntensity"]["mean"],5)
        self.assertEqual(f["frames"]["mean"],4)
        self.assertEqual(f["meanUnmaskedDVARS"]["mean"],1)
        self.assertEqual(f["globalSignalMean"]["mean"],1.5)

    def test_inventory_fingerprint_and_total_budget(self):
        manifest = build_manifest(self.root,self.review,"eeg")
        self.assertEqual(manifest["bytes"],self.eeg.stat().st_size)
        self.assertEqual(manifest["contentSetSha256"],self.run_report("eeg")["inputContentSetSha256"])
        self.assertFalse(manifest["bidsValidated"])
        with self.assertRaises(ValueError):
            build_manifest(self.root,self.review,"eeg",max_bytes=1024)
        with self.assertRaises(ValueError):
            build_manifest(self.root,{**self.review,"processingCleared":False},"eeg")

    def test_assume_unchanged_cannot_hide_tampered_tracked_payload(self):
        git(self.root,"update-index","--assume-unchanged",str(self.eeg.relative_to(self.root)))
        payload = self.eeg.read_bytes()
        self.eeg.write_bytes(b"X"+payload[1:])
        self.assertFalse(git(self.root,"status","--porcelain"))
        with self.assertRaisesRegex(ValueError,"reviewed Git blob"):
            build_manifest(self.root,self.review,"eeg")
        with self.assertRaisesRegex(ValueError,"reviewed Git blob"):
            self.run_report("eeg")

if __name__ == "__main__":
    unittest.main()
