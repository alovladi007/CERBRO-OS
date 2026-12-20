"""Small generated fixtures only. The real cohort caches are never CI inputs."""
from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
import zlib

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import evidence_audit as audit
import packed_imagery as packed


class AuditTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        x = np.array([17, 0, 65535, 10, 32768, 32767], dtype="<u2")
        self.raw = x.tobytes()
        self.digest = sha256(self.raw).hexdigest()
        self.data = zlib.compress(np.diff(x, prepend=np.zeros(1, dtype="<u2")).tobytes())
        self.edf = self.root / packed.IMAGERY[0]
        self.cache = self.edf.with_suffix(".edf.z")

    def test_original_precedence_and_modular_differences(self):
        self.cache.write_bytes(self.data)
        self.assertEqual(packed.recording(self.edf, self.digest), self.raw)
        self.edf.write_bytes(b"bad")
        with self.assertRaises(ValueError):
            packed.recording(self.edf, self.digest)
        self.edf.write_bytes(self.raw)
        self.cache.write_bytes(b"bad")
        self.assertEqual(packed.recording(self.edf, self.digest), self.raw)

    def test_reject_broken_and_oversize_streams(self):
        with patch.object(packed, "LIMIT", len(self.raw)):
            for bad in (self.data+b"x", self.data*2, self.data[:-1], b"bad", zlib.compress(b"x"),
                        zlib.compress(b""), zlib.compress(bytes(5000))):
                with self.assertRaises(ValueError):
                    packed.unpack(bad, self.digest)
        with self.assertRaises(ValueError):
            packed.unpack(self.data, "0"*64)

    def test_no_symlink_fallback(self):
        other = self.root / "other"
        other.write_bytes(self.data)
        self.cache.symlink_to(other)
        with self.assertRaises(ValueError):
            packed.recording(self.edf, self.digest)
        self.cache.unlink()
        self.cache.write_bytes(self.data)
        self.edf.symlink_to(self.root/"absent")
        with self.assertRaises(ValueError):
            packed.recording(self.edf, self.digest)

    def test_partial_inventory_and_corruption(self):
        entry = dict(bytes=len(self.raw), sha256=self.digest)
        with patch.object(audit.connectome_fetch, "manifest", return_value={"a": entry, "b": entry}):
            (self.root/"a").write_bytes(self.raw)
            result = audit.audit({"connect": self.root})
            self.assertFalse(result["complete"])
            self.assertEqual(result["studies"]["connect"]["archives"], 1)
            self.assertEqual(result["studies"]["connect"]["status"], "partial")
            (self.root/"b").write_bytes(self.raw)
            self.assertTrue(audit.audit({"connect": self.root})["complete"])
            (self.root/"a").write_bytes(bytes(len(self.raw)))
            self.assertEqual(audit.audit({"connect": self.root})["studies"]["connect"], {"status":"failed"})

    def test_failed_study_does_not_disclose_paths_or_hide_other_results(self):
        with patch.dict(audit.STUDIES, {"phys": lambda p: {"recordings": 327}}):
            result = audit.audit({"sleep": self.root/"private-id", "phys": self.root})
        self.assertFalse(result["complete"])
        self.assertEqual(result["studies"]["phys"]["status"], "verified")
        self.assertNotIn("private-id", json.dumps(result))
        self.assertNotIn(str(self.root), json.dumps(result))

    def test_private_directory(self):
        self.root.chmod(0o755)
        with patch.dict(audit.STUDIES, {"phys": lambda p: {"recordings": 327}}):
            self.assertFalse(audit.audit({"phys": self.root})["complete"])
