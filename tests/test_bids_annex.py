"""Checksum-addressed Git-annex metadata and payload integrity tests; synthetic only."""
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
from bids_release_gate import run_pipeline, select_inputs, verify_snapshot


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.DEVNULL).decode().strip()


class AnnexIntegrityTests(unittest.TestCase):
    def make_snapshot(self, root):
        git(root, "init", "-q")
        git(root, "config", "user.email", "synthetic@example.invalid")
        git(root, "config", "user.name", "Synthetic")
        (root / "dataset_description.json").write_text(json.dumps({
            "Name": "Synthetic annex demo", "BIDSVersion": "1.9.0", "License": "CC0"
        }))
        raw = b"ONE SYNTHETIC CHANNEL; NOT ACTUAL EEG OR PERSONAL DATA"
        digest = hashlib.sha256(raw).hexdigest()
        key = f"SHA256E-s{len(raw)}--{digest}.edf"
        obj = root / ".git" / "annex" / "objects" / "aa" / "bb" / key / key
        obj.parent.mkdir(parents=True)
        obj.write_bytes(raw)
        path = root / "sub-synthetic" / "eeg" / "sub-synthetic_task-rest_eeg.edf"
        path.parent.mkdir(parents=True)
        path.symlink_to(os.path.relpath(obj, path.parent))
        git(root, "add", "dataset_description.json", "sub-synthetic")
        git(root, "commit", "-qm", "Synthetic annex fixture")
        git(root, "tag", "1.0.0")
        commit = git(root, "rev-parse", "HEAD")
        review = dict(schema="cerebro-openneuro-review-v1", repository="openneuro", accession="ds000001",
                      version="1.0.0", commit=commit,
                      sourceUrl="https://openneuro.org/datasets/ds000001/versions/1.0.0",
                      license="CC0-1.0", publicSnapshot=True, privacyCleared=True, commercialUseCleared=True,
                      restrictions="none", purpose="local-processing", processingCleared=True,
                      permittedModalities=["eeg"], reviewer="synthetic", benchmarkCleared=True,
                      reviewedOn=dt.date.today().isoformat(), expiresOn=dt.date.today().isoformat())
        return obj, review

    def test_real_annex_key_verified_but_payload_tampering_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "ds"
            root.mkdir()
            payload, review = self.make_snapshot(root)
            validator = Path(tmp) / "approved-validator"
            validator.write_text("#!/bin/sh\nexit 0\n")
            validator.chmod(0o700)
            vsha = hashlib.sha256(validator.read_bytes()).hexdigest()
            with patch("bids_release_gate.read_and_measure", return_value={"channels": 1}):
                result = run_pipeline(root, review, validator, vsha, "eeg")
                self.assertEqual(result["inputFiles"], 1)
                # Git status remains clean because Git tracks only annex symlinks.
                before = payload.read_bytes()
                payload.write_bytes(b"X" + before[1:])  # Same byte size, wrong SHA256.
                self.assertFalse(git(root, "status", "--porcelain", "--untracked-files=all"))
                with self.assertRaisesRegex(ValueError, "does not match pinned SHA-256"):
                    run_pipeline(root, review, validator, vsha, "eeg")

    def test_bad_size_and_unknown_annex_keys_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "ds"
            root.mkdir()
            payload, review = self.make_snapshot(root)
            r, entries = verify_snapshot(root, review)
            self.assertEqual(len(select_inputs(r, entries, "eeg", 1, 1_000_000)), 1)
            payload.write_bytes(payload.read_bytes() + b"extra")
            with self.assertRaisesRegex(ValueError, "checksum/size key"):
                select_inputs(r, entries, "eeg", 1, 1_000_000)


if __name__ == "__main__":
    unittest.main()
