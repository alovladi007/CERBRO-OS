"""The official validator must never see an incomplete or redirected ds004148 tree."""
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import brainvision_snapshot as snapshot


class Snapshot(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.key = "MD5E-s4--" + "a"*32 + ".set"
        self.rel = "derivatives/preprocessed data/data/test.set"
        self.target = Path(".git/annex/objects/ab/cd") / self.key / self.key
        self.link = "../../../" + str(self.target)
        self.payload = self.root / self.target
        self.payload.parent.mkdir(parents=True)
        self.payload.write_bytes(b"demo")
        self.logical = self.root / self.rel
        self.logical.parent.mkdir(parents=True)
        self.logical.symlink_to(self.link)
        self.meta = self.root / "participants.tsv"
        self.meta.write_bytes(b"abc")
        self.entries = {self.rel: ("120000", snapshot.git_blob_digest(self.link.encode())),
                        self.meta.name: ("100644", snapshot.git_blob_digest(b"abc"))}
        self.layout = {self.rel: (self.target, 4), self.meta.name: (None, 3)}

    def verify(self):
        snapshot.check_checkout(self.root, self.entries, self.layout)

    def test_presence_does_not_open_derivative_content(self):
        original = Path.open
        opened = []
        def record(path, *args):
            opened.append(path)
            return original(path, *args)
        with patch.object(Path, "open", record):
            self.verify()
        self.assertEqual(opened, [self.meta])

    def test_ignored_metadata_edit_and_size_change(self):
        self.meta.write_bytes(b"xyz")  # Same length, different Git blob.
        with self.assertRaises(ValueError):
            self.verify()
        self.meta.write_bytes(b"abc")
        self.payload.write_bytes(b"bad")
        with self.assertRaises(ValueError):
            self.verify()
        self.payload.unlink()
        with self.assertRaises(OSError):
            self.verify()

    def test_reject_redirection_and_pointer_replacement(self):
        self.payload.unlink()
        other = self.root / "other"
        other.write_bytes(b"demo")
        self.payload.symlink_to(other)
        with self.assertRaises(ValueError):
            self.verify()
        self.logical.unlink()
        self.logical.symlink_to(other)
        with self.assertRaises(ValueError):
            self.verify()

    def test_invalid_annex_key_or_depth(self):
        for link in [self.link[3:], "../"+self.link, self.link.replace(".set", ".eeg"),
                     self.link.replace("MD5E-s4", "MD5E-s0"), self.link+"x",
                     self.link.replace("/ab/", "/../"), str(self.payload)]:
            with self.assertRaises(ValueError):
                snapshot.annex_target(self.rel, link)

    @unittest.skipUnless(os.getenv("DS004148_METADATA"), "offline release metadata optional")
    def test_real_annex_footprint(self):
        root = Path(os.environ["DS004148_METADATA"])
        entries = snapshot.git_entries(root)
        _, report = snapshot.inspect_layout(root, entries)
        self.assertEqual(report["trackedFiles"], 6497)
        self.assertEqual(report["annexFiles"], 3609)
        self.assertEqual(report["logicalBytes"], 100121522538)
        self.assertEqual(report["annexBytes"], 100119400044)
        self.assertEqual(report["groups"]["eeg"]["bytes"], 32933230453)
        self.assertEqual(report["groups"]["derivatives"]["bytes"], 67184709016)
        self.assertFalse(report["payloadValidated"])
        self.assertNotIn("sub-", json.dumps(report))
        self.assertNotIn("MD5E", json.dumps(report))
