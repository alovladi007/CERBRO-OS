"""Generated release structure, validation and controlled acquisition checks. No network."""
import gzip
from hashlib import md5, sha256
from io import BytesIO
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import camri_inventory as src
import camri_source as source
import camri_validation as validator


def fixture(endian="<", second=False):
    offset = 544 if second else 352
    raw = bytearray(offset+2*3*4*2)
    struct.pack_into(endian+"i", raw, 0, offset-4)
    if second:
        raw[4:12] = b"n+2\0\r\n\x1a\n"
        struct.pack_into(endian+"hh4q", raw, 12, 4, 16, 3, 2, 3, 4)
        struct.pack_into(endian+"q", raw, 168, offset)
    else:
        raw[344:348] = b"n+1\0"
        struct.pack_into(endian+"4h", raw, 40, 3, 2, 3, 4)
        struct.pack_into(endian+"hh", raw, 70, 4, 16)
        struct.pack_into(endian+"f", raw, 108, offset)
    return raw


def pair(data):
    return len(data), md5(data, usedforsecurity=False).hexdigest()


class Camri(unittest.TestCase):
    def setUp(self):
        self.addCleanup(os.umask, os.umask(0o077))
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.raw = gzip.compress(fixture())
        self.name = "sub-888/ses-1/anat/sub-888_ses-1_acq-RARE_T2w.nii.gz"
        self.images = {self.name: pair(self.raw)}
        self.text = {"CHANGES": b"generated"}
        self.payload = self.root/"payload"
        self.payload.mkdir()
        self.image = self.payload/Path(self.name).name
        self.image.write_bytes(self.raw)

    def test_protocol_and_metadata_locks(self):
        self.assertEqual(sha256((ROOT/"docs/CAMRI-VALIDATION-PLAN.md").read_bytes()).hexdigest(), src.PLAN)
        changed = [src.COMMIT.encode(), src.COMMIT.encode(), b"other tree"]
        with patch.object(src, "safe_git", side_effect=changed):
            (self.root/"metadata").mkdir()
            with self.assertRaisesRegex(ValueError, "inventory"):
                src.inventory(self.root)
        key = b"MD5E-s300000--"+b"a"*32+b".nii.gz"
        target = b"../../../.git/annex/objects/aa/bb/"+key+b"/"+key
        self.assertEqual(src.pointer(target), (300000, "a"*32))
        for unsafe in (key, target+b"/", target[:-5], target.replace(b"300000", b"2000000"),
                       target.replace(b"MD5E", b"SHA256E")):
            with self.assertRaises(ValueError):
                src.pointer(unsafe)

    def test_header_size_bit_depth_offset_and_body(self):
        for order in ("<", ">"):
            for second in (False, True):
                self.assertEqual(src.verify_structure(gzip.compress(fixture(order, second))), 540 if second else 348)
        for position, fmt, value in ((40, "h", 0), (42, "h", 0), (72, "h", 8), (108, "f", 344),
                                     (108, "f", 352.25), (344, "i", 0)):
            raw = fixture()
            struct.pack_into("<"+fmt, raw, position, value)
            with self.assertRaises(ValueError):
                src.verify_structure(gzip.compress(raw))
        for invalid in (self.raw[:-2], self.raw+b"extra", gzip.compress(fixture()[:-1]),
                        gzip.compress(fixture()+b"x")):
            with self.assertRaises(ValueError):
                src.verify_structure(invalid)
        with patch.object(src, "EXPANDED_LIMIT", 399):
            with self.assertRaisesRegex(ValueError, "gzip"):
                src.verify_structure(self.raw)

    def test_staging_rechecks_payload_and_exact_tree(self):
        out = self.root/"copy"
        hashes = src.stage(self.root, out, self.text, self.images)
        self.assertEqual(src.blob_hash(self.text | {self.name:self.raw}), src.fingerprint(hashes))
        self.assertEqual(src.examine(out, self.text, self.images, hashes, structure=True)["nifti1"], 1)
        self.assertFalse((out/self.name).samefile(self.image))
        (out/"unexpected").touch()
        with self.assertRaisesRegex(ValueError, "scope"):
            src.examine(out, self.text, self.images, hashes, structure=False)
        (out/"unexpected").unlink()
        (out/self.name).write_bytes(b"X"*len(self.raw))
        with self.assertRaisesRegex(ValueError, "changed"):
            src.examine(out, self.text, self.images, hashes, structure=False)
        self.image.unlink()
        with self.assertRaisesRegex(ValueError, "scope"):
            src.cache(self.root, self.images)

    def test_wrong_files_and_links_are_refused(self):
        self.image.write_bytes(self.raw[::-1])
        with self.assertRaisesRegex(ValueError, "pointer-mismatch"):
            src.cache(self.root, self.images)
        self.image.unlink()
        extra = self.root/"elsewhere"
        extra.write_bytes(self.raw)
        self.image.symlink_to(extra)
        with self.assertRaises(ValueError):
            src.cache(self.root, self.images)
        self.image.unlink()
        self.image.hardlink_to(extra)
        with self.assertRaises(ValueError):
            src.cache(self.root, self.images)
        with self.assertRaises(ValueError):
            src.layout(self.root, ["../untrusted"])

    def test_generated_transport_only_fixed_https_no_redirect_or_oversized_body(self):
        with patch.object(source, "build_opener") as opener:
            for body in (self.raw, self.raw+b"extra", self.raw[::-1]):
                response = BytesIO(body)
                response.status = 200
                response.url = source.BASE+self.name
                opener.return_value.open.return_value = response
                if body == self.raw:
                    self.assertEqual(source.fetch(self.name, pair(body)), body)
                else:
                    with self.assertRaises(ValueError):
                        source.fetch(self.name, pair(self.raw))
                opener.return_value.open.assert_called_with(source.BASE+self.name, timeout=35)
            with self.assertRaises(ValueError):
                source.fetch("../outside", pair(self.raw))
            self.assertIsNone(source.NoRedirect().redirect_request(None))
        with patch.object(source, "fetch", side_effect=AssertionError("unexpected retrieval")), \
                patch.object(src, "inventory", return_value=(self.text, self.images, set())):
            self.assertEqual(source.acquire(self.root)["reused"], 1)

    def test_contradictory_or_partial_validator_output_cannot_pass(self):
        subjects = {str(i) for i in range(16)}
        summary = dict(schemaVersion="2.0.1", totalFiles=66, size=src.BYTES, subjects=sorted(subjects),
                       sessions=["1","2"], modalities=["MRI"], dataTypes=["anat"], dataProcessed=False)
        validator.check_scope(summary, subjects)
        for field, value in (("totalFiles", 65), ("size", 0), ("subjects", []), ("modalities", ["EEG"]),
                             ("sessions", ["1"]), ("dataTypes", ["func"]), ("dataProcessed", True)):
            with self.assertRaisesRegex(ValueError, "validator-coverage"):
                validator.check_scope(dict(summary, **{field:value}), subjects)
        for level, status in (("warning", 16), ("error", 0), ("unsupported", 0), ("warning", 0), ("error", 16)):
            issue = dict(code="CHECK", severity=level, location="hidden-input", issueMessage="PRIVATE")
            result = json.dumps(dict(summary=summary, issues=dict(issues=[issue])))
            with patch.object(validator, "execute", return_value=(status, result, {})):
                if (level, status) in (("warning",0), ("error",16)):
                    _, output, _ = validator.validate([], self.root)
                    self.assertNotIn("PRIVATE", json.dumps(output))
                    self.assertNotIn("hidden-input", json.dumps(output))
                else:
                    with self.assertRaises(ValueError):
                        validator.validate([], self.root)

    def test_wrong_runtime_and_wheel_cannot_run(self):
        binary = self.root/"runtime"
        binary.write_bytes(b"generated")
        binary.chmod(0o700)
        with self.assertRaisesRegex(ValueError, "runtime"):
            validator.runtime(binary, self.root/"wheel", self.root)
        with patch.object(validator, "DENO_SHA", sha256(b"generated").hexdigest()), \
                patch.object(src, "read_file", return_value=b"wrong wheel"):
            with self.assertRaisesRegex(ValueError, "wheel"):
                validator.runtime(binary, self.root/"wheel", self.root)


if __name__ == "__main__":
    unittest.main()
