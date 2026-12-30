"""Offline generated controls. No participant inputs are needed."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
import zlib

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_cache_recovery as cache


class Recovery(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.source = self.root / "private-source"
        self.source.mkdir(mode=0o700)
        self.raw = b"\x01\x00\x05\x00"
        self.digest = sha256(self.raw).hexdigest()
        self.write(cache.phys.INDEX, b"fixture")

    def write(self, name, raw):
        path = self.source / name
        path.write_bytes(raw)
        path.chmod(0o600)
        return path

    def test_mixed_and_no_fallback(self):
        packed = zlib.compress(b"\x01\x00\x04\x00")
        self.write("one", self.raw)
        self.write("two.z", packed)
        self.write("three", b"wrong")
        self.write("three.z", packed)
        self.write("four.z", packed + b"x")
        (self.source / "five").symlink_to("missing")
        self.write("five.z", packed)
        self.write("six", self.raw).chmod(0o644)
        os.mkfifo(self.source / "seven", mode=0o600)
        os.link(self.write("eight", self.raw), self.source / "alias")
        manifest = dict.fromkeys("one two three four five six seven eight nine".split(), self.digest)
        row, missing = cache.scan("source", self.source, manifest, "pin", {})
        self.assertEqual(missing, {"nine"})
        self.assertEqual(row, dict(expected=9, verified=2, packed=1, missing=1, rejected=6, manifestSha256="pin"))

    def test_reduced_content_and_structure(self):
        values = {k: np.arange(5) for k in ("marker", "left", "right", "left_voltage",
                                            "left_mi", "right_mi", "right_voltage")}
        expected = cache.cho_fetch.hashes(values)
        for update, writer, valid in (({}, np.savez, True), ({"right": np.arange(4)}, np.savez, False),
                                      ({"marker": np.array([None])}, np.savez, False),
                                      ({"extra": 3}, np.savez, False), ({}, np.savez_compressed, False)):
            buf = BytesIO()
            writer(buf, **(values | update))
            self.write("item.npz", buf.getvalue())
            row, _ = cache.scan("cho", self.source, {"item": {"reduced": expected}}, "pin", {})
            self.assertEqual(row["verified"], int(valid))
            self.assertEqual(row["rejected"], int(not valid))

    def test_external_counts_and_omissions(self):
        for key in ("graz", "cho"):
            root = self.root / key
            root.mkdir(mode=0o700)
            with patch.object(cache.phys, "inventory", return_value=dict.fromkeys(cache.phys.IMAGERY, self.digest)):
                report = cache.audit(self.source, **{key: root})
            self.assertEqual(report["completeInputs"], [])
            self.assertEqual(report["groups"][key]["missing"], cache.EXPECTED[key])
            self.assertEqual(report["omitted"], ["cho" if key == "graz" else "graz"])
            self.assertNotIn("private-source", json.dumps(report))

    def test_external_depends_on_source_and_late_changes_stop_review(self):
        root = self.root / "graz"
        root.mkdir(mode=0o700)
        with patch.object(cache.phys, "inventory", return_value={"x": self.digest}), \
             patch.object(cache, "EXPECTED", {"source": 1, "graz": 1}), \
             patch.object(cache.graz_fetch, "manifest", return_value={"item": self.digest}):
            item = root / "item"
            item.write_bytes(self.raw)
            item.chmod(0o600)
            self.assertEqual(cache.audit(self.source, root)["completeInputs"], [])
            self.write("x", self.raw)
            self.assertEqual(cache.audit(self.source, root)["completeInputs"], ["source", "graz"])
            original = cache.verify

            def mutate(group, *args):
                original(group, *args)
                if group == "graz":
                    self.write("x", b"late")

            with patch.object(cache, "verify", mutate), self.assertRaises(ValueError):
                cache.audit(self.source, root)

    def test_invalid_roots_and_cli_do_not_disclose(self):
        with self.assertRaises(ValueError):
            cache.audit(self.source, self.source)
        with self.assertRaises(ValueError):
            cache.audit(self.source)
        (self.root / ".git").mkdir()
        with self.assertRaises(ValueError):
            cache.session.private(self.source, True)
        for args in ([str(self.source)], [str(self.source), "--private-flag"]):
            proc = subprocess.run([sys.executable, "-I", "-B", cache.__file__, *args],
                                  capture_output=True, timeout=90)
            self.assertEqual(proc.returncode, 1)
            self.assertEqual(proc.stdout, b"")
            self.assertNotIn(b"private-source", proc.stderr)
            self.assertNotIn(b"private-flag", proc.stderr)
            self.assertNotIn(b"Traceback", proc.stderr)

    def test_pilot_does_not_fill_missing_positions(self):
        names = [key[4:] for key in cache.pilot.NAMES]
        with patch.object(cache.pilot, "archive") as archive, patch.object(cache.pilot, "inventory"):
            archive.return_value.__enter__.return_value.read.return_value = self.raw
            index = dict.fromkeys(names, self.digest)
            report = cache.crosscheck(None, index, set(names[:3]))
            self.assertEqual(report["absentFromCache"], 3)
            self.assertEqual(report["creditedToCache"], 0)
            index[names[-1]] = "changed"
            with self.assertRaises(ValueError):
                cache.crosscheck(None, index, set())


if __name__ == "__main__":
    unittest.main()
