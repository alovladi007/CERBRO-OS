"""Offline coverage for bounded acquisition and incomplete private caches."""
import hashlib
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import motor_resume as r


class ResumeTest(unittest.TestCase):
    def test_bad_local_byte_stream_never_falls_back_to_download(self):
        with TemporaryDirectory() as d, patch.object(r, "build_opener") as op:
            root = Path(d)
            name = r.mr.NAMES[0]
            digest = hashlib.sha256(b"raw").hexdigest()
            with self.assertRaises(ValueError):
                r.fetch(name, digest, root, True)
            (root/name).write_bytes(b"broken")
            with self.assertRaises(ValueError):
                r.fetch(name, digest, root)
            (root/name).write_bytes(b"raw")
            self.assertEqual(r.fetch(name, digest, root, True), b"raw")
            (root/name).unlink()
            (root/name).symlink_to(root/"absent")
            with self.assertRaises(ValueError):
                r.fetch(name, digest, root)
            op.assert_not_called()

    def test_interrupted_reduction_never_installed(self):
        with TemporaryDirectory() as d:
            def fail(path, name, *args):
                (path/(name+".json.gz")).write_bytes(b"partial")
                raise OSError("interrupted")
            with patch.object(r.mr, "store", side_effect=fail), self.assertRaises(OSError):
                r.install(Path(d), r.mr.NAMES[0], "dummy", b"")
            self.assertFalse(list(Path(d).iterdir()))

    def test_resume_one_absence_keeps_all_other_reductions(self):
        names = r.mr.NAMES[:11]
        checks = {n: hashlib.sha256(n.encode()).hexdigest() for n in names}
        def fake_store(path, name, digest, data):
            self.assertEqual(hashlib.sha256(data).hexdigest(), digest)
            (path/(name+".json.gz")).write_bytes(data)
        with (TemporaryDirectory() as d, TemporaryDirectory() as source,
              patch.object(r.mr, "NAMES", names), patch.object(r.mr, "release", return_value=checks),
              patch.object(r.mr, "store", side_effect=fake_store) as store,
              patch.object(r.mr, "load") as load, patch.object(r, "build_opener") as op):
            root, raw = Path(d), Path(source)
            (root/r.INDEX).write_bytes(b"mocked")
            for name in names:
                if name != names[3]:
                    (raw/name).write_bytes(name.encode())
            self.assertEqual(r.resume(root, status=True)["remaining"], 11)
            self.assertEqual(r.resume(root, raw, 2, True, limit=2),
                             dict(verified=2, remaining=9, created=2, complete=False))
            self.assertEqual(r.resume(root, status=True)["verified"], 2)
            load.reset_mock()
            with self.assertRaisesRegex(ValueError,"1 missing"):
                r.resume(root, raw, 3, True)
            self.assertEqual(store.call_count, 10)
            load.reset_mock()
            (raw/names[3]).write_bytes(names[3].encode())
            r.resume(root, raw, 3, True)
            self.assertEqual(load.call_count, 10)
            self.assertEqual(store.call_count, 11)
            r.resume(root, raw, 3, True)
            self.assertEqual(load.call_count, 21)
            self.assertEqual(store.call_count, 11)
            op.assert_not_called()

    def test_offline_empty_and_invalid_concurrency(self):
        with TemporaryDirectory() as d, patch.object(r, "retrieve") as fetch:
            for limit in (0, False, -1):
                with self.assertRaises(ValueError):
                    r.resume(Path(d), limit=limit)
            for workers in (False, 0, 9):
                with self.assertRaises(ValueError):
                    r.resume(Path(d), workers=workers)
            with self.assertRaisesRegex(ValueError,"Missing release index"):
                r.resume(Path(d), offline=True)
            fetch.assert_not_called()


if __name__ == "__main__":
    unittest.main()
