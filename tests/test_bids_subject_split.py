"""Synthetic, independent tests for subject/session splitting and input integrity."""
from __future__ import annotations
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
from bids_subject_split import build_subject_splits, select_partition
from bids_release_gate import run_pipeline


def git(path, *args):
    return subprocess.check_output(["git", "-C", str(path), *args], stderr=subprocess.DEVNULL).decode().strip()


class SubjectHeldOutTests(unittest.TestCase):
    def entries(self, count=15):
        entries = {}
        for i in range(count):
            subject = f"sub-p{i:03d}"
            for session in ("ses-A", "ses-B"):
                entries[f"{subject}/{session}/eeg/{subject}_{session}_task-rest_eeg.edf"] = ("100644", "a" * 40)
        return entries

    def test_subjects_and_all_sessions_stay_in_one_partition(self):
        entries = self.entries()
        secret = "17" * 32
        a, manifest = build_subject_splits(entries, "eeg", "ds000001", "a" * 40, secret)
        b, again = build_subject_splits(dict(reversed(list(entries.items()))), "eeg", "ds000001", "a" * 40, secret)
        self.assertEqual(a, b)
        self.assertEqual(manifest, again)
        self.assertEqual([manifest["counts"][name]["subjects"] for name in ("train", "validation", "test")], [9, 3, 3])
        self.assertEqual(sum(v["files"] for v in manifest["counts"].values()), 30)
        self.assertEqual(len(manifest["assignmentHmacSha256"]), 64)
        self.assertNotIn("sub-p", json.dumps(manifest))
        groups = [select_partition(a, name) for name in ("train", "validation", "test")]
        self.assertEqual(set.union(*groups), set(a))
        self.assertFalse(any(groups[i] & groups[j] for i in range(3) for j in range(i + 1, 3)))
        self.assertNotEqual(build_subject_splits(entries, "eeg", "ds000001", "b" * 40, secret)[1]["assignmentHmacSha256"], manifest["assignmentHmacSha256"])

    def test_dataset_wide_partition_is_shared_across_modalities(self):
        entries = self.entries(30)
        for i in range(5, 30):
            subject = f"sub-p{i:03d}"
            entries[f"{subject}/anat/{subject}_T1w.nii.gz"] = ("100644", "b" * 40)
        a, eeg = build_subject_splits(entries, "eeg", "ds000001", "a" * 40, "17" * 32)
        b, anat = build_subject_splits(entries, "anat", "ds000001", "a" * 40, "17" * 32)
        self.assertEqual(a, b)
        self.assertEqual(eeg["assignmentHmacSha256"], anat["assignmentHmacSha256"])
        self.assertEqual(sum(x["subjects"] for x in eeg["counts"].values()), 30)
        self.assertEqual(sum(x["subjects"] for x in anat["counts"].values()), 25)

    def test_split_rejects_unapproved_key_or_small_cohort(self):
        for key in (None, "abc", "0" * 64, 37):
            with self.assertRaises(ValueError):
                build_subject_splits(self.entries(), "eeg", "ds000001", "a" * 40, key)
        with self.assertRaises(ValueError):
            build_subject_splits(self.entries(4), "eeg", "ds000001", "a" * 40, "17" * 32)
        with self.assertRaises(ValueError):
            select_partition({"sub-1": "train"}, "all")

    def make_dataset(self, root):
        git(root, "init", "-q")
        git(root, "config", "user.email", "synthetic@example.invalid")
        git(root, "config", "user.name", "Synthetic")
        (root / "dataset_description.json").write_text(json.dumps({"Name": "Synthetic OpenNeuro fixture", "BIDSVersion": "1.9.0", "License": "CC0"}))
        for i in range(5):
            sid = f"sub-s{i}"
            for session in ("ses-A", "ses-B"):
                file = root / sid / session / "eeg" / f"{sid}_{session}_task-rest_eeg.edf"
                file.parent.mkdir(parents=True, exist_ok=True)
                file.write_bytes(f"SYNTHETIC-{sid}-{session}".encode())
        git(root, "add", ".")
        git(root, "commit", "-qm", "Synthetic dataset")
        git(root, "tag", "1.0.0")
        return git(root, "rev-parse", "HEAD")

    def review(self, commit, **changes):
        d = dict(schema="cerebro-openneuro-review-v1", repository="openneuro", accession="ds000001",
                 version="1.0.0", commit=commit,
                 sourceUrl="https://openneuro.org/datasets/ds000001/versions/1.0.0",
                 license="CC0-1.0", publicSnapshot=True, privacyCleared=True, commercialUseCleared=True,
                 restrictions="none", purpose="local-processing", processingCleared=True,
                 permittedModalities=["eeg"], benchmarkCleared=True, reviewer="synthetic",
                 reviewedOn=dt.date.today().isoformat(), expiresOn=dt.date.today().isoformat())
        d.update(changes)
        return d

    def test_end_to_end_heldout_report_is_aggregate_only(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / "dataset"
            root.mkdir()
            commit = self.make_dataset(root)
            validator = Path(td) / "validator"
            validator.write_text("#!/bin/sh\nexit 0\n")
            validator.chmod(0o700)
            digest = hashlib.sha256(validator.read_bytes()).hexdigest()
            reports = {}
            with patch.dict(os.environ, {"CEREBRO_DEPLOYMENT_PLANE": "commercial"}), patch(
                "bids_release_gate.read_and_measure", return_value={"channels": 2, "meanChannelRms": 3.0}
            ):
                for partition in ("train", "validation", "test"):
                    reports[partition] = run_pipeline(
                        root, self.review(commit), validator, digest, "eeg",
                        max_files=16, partition=partition, split_key="17" * 32
                    )
            total = sum(r["inputFiles"] for r in reports.values())
            self.assertEqual(total, 10)
            self.assertEqual(reports["test"]["partition"], "test")
            for report in reports.values():
                self.assertEqual(report["splitManifest"], reports["test"]["splitManifest"])
                self.assertEqual(len(report["inputContentSetSha256"]), 64)
                self.assertNotIn("sub-s", json.dumps(report))
                self.assertNotIn(str(root), json.dumps(report))
            with patch("bids_release_gate.read_and_measure", return_value={"channels": 2}):
                with self.assertRaises(ValueError):
                    run_pipeline(root, self.review(commit, benchmarkCleared=False), validator, digest, "eeg",
                                 partition="test", split_key="17" * 32)

    def test_detects_payload_changing_during_processing(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / "dataset"
            root.mkdir()
            commit = self.make_dataset(root)
            validator = Path(td) / "validator"
            validator.write_text("#!/bin/sh\nexit 0\n")
            validator.chmod(0o700)
            digest = hashlib.sha256(validator.read_bytes()).hexdigest()

            def mutate(path, modality):
                path.write_bytes(path.read_bytes() + b"CHANGED")
                return {"channels": 1}

            with patch("bids_release_gate.read_and_measure", side_effect=mutate):
                with self.assertRaisesRegex(ValueError, "changed during analysis"):
                    run_pipeline(root, self.review(commit), validator, digest, "eeg", max_files=16)

    def test_fails_if_untracked_participant_file_introduced(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td) / "dataset"
            root.mkdir()
            commit = self.make_dataset(root)
            extra = root / "sub-s0" / "ses-A" / "eeg" / "sub-s0_ses-A_task-other_eeg.edf"
            extra.write_bytes(b"UNREVIEWED")
            validator = Path(td) / "validator"
            validator.write_text("#!/bin/sh\nexit 0\n")
            validator.chmod(0o700)
            digest = hashlib.sha256(validator.read_bytes()).hexdigest()
            with self.assertRaisesRegex(ValueError, "unreviewed modifications"):
                run_pipeline(root, self.review(commit), validator, digest, "eeg", max_files=16)


if __name__ == "__main__":
    unittest.main()
