"""Generated EDF+C only. No public downloads and no real recordings in this suite."""
from contextlib import ExitStack, redirect_stderr
from io import StringIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_stream as stream
from test_eeg_reliability import generated

study = stream.study


def recording(run):
    """Give the independent EDF reader a complete annotation calibration and a valid timestamp."""
    rate, seconds = (128 if run % 2 else 160), (36 if run in (4, 12) else 1)
    raw = bytearray(generated(rate, seconds))
    raw[8:15] = b"X X X X"
    raw[168:184] = f"{run:02}.01.2400.00.00".encode()
    for column, value in [(104, -1), (112, 1), (120, -32768), (128, 32767)]:
        start = 256 + 65 * column + 64 * 8
        raw[start:start + 8] = str(value).ljust(8).encode()
    if run == 4:
        # Cover both an actual paired RMSE here and the abstention path in run 12.
        rng = np.random.default_rng(492)
        block = np.frombuffer(raw, dtype="<i2", offset=66 * 256).reshape(seconds, -1)
        block[:, :rate * 64] = rng.integers(-100, 101, size=(seconds, rate * 64), dtype="i2")
    return bytes(raw)


@unittest.skipUnless(hasattr(os, "memfd_create") and Path("/dev/shm").is_dir(), "Linux memfd required")
class Streaming(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = {f"S001R{i:02}.edf": recording(i) for i in range(1, 15)}
        cls.imagery = tuple(k for k in cls.data if int(k[5:7]) in (4, 8, 12))
        cls.manifest = "".join(f"{stream.digest(data)}  S001/{k}\n" for k, data in reversed(cls.data.items())).encode()
        patches = ExitStack()
        cls.addClassCleanup(patches.close)
        patches.enter_context(patch.object(study.source, "PIN", stream.digest(cls.manifest)))
        patches.enter_context(patch.object(study.source, "IMAGERY", cls.imagery))
        patches.enter_context(patch.object(study.motor_release, "NAMES", tuple(cls.data)))
        with TemporaryDirectory() as directory, redirect_stderr(StringIO()):
            root = Path(directory)
            (root / study.source.INDEX).write_bytes(cls.manifest)
            for name, raw in cls.data.items():
                (root / name).write_bytes(raw)
            cls.expected = {}
            for scope in ("all", "imagery"):
                report = study.audit(root, scope, cross_check=True)
                cls.expected[scope] = ("export const evidence = " + json.dumps(
                    report, sort_keys=True, indent=2, allow_nan=False) + ";\n").encode()
                if scope == "all":
                    coverage = {k: (v["files"], v["bytes"], v["samples"]) for k, v in report["groups"].items()}
        patches.enter_context(patch.object(stream, "COVERAGE", coverage))
        patches.enter_context(patch.object(stream, "IMAGERY_SHA", stream.digest(cls.expected["imagery"])))

    def setUp(self):
        root = Path(self.enterContext(TemporaryDirectory()))
        self.cache, self.state = root / "sparse", root / "resume"
        self.cache.mkdir(mode=0o700)
        (self.cache / study.source.INDEX).write_bytes(self.manifest)
        self.enterContext(redirect_stderr(StringIO()))
        self.download = self.enterContext(patch.object(study, "download", side_effect=lambda name, _: self.data[name]))

    def seed(self, *names):
        for name in names:
            (self.cache / name).write_bytes(self.data[name])

    def run_stream(self, **options):
        return stream.run(self.cache, self.state, **options)

    def offline_partial(self):
        self.seed(self.imagery[0])
        with self.assertRaisesRegex(ValueError, "incomplete"):
            self.run_stream()
        self.download.assert_not_called()
        return self.state / (self.imagery[0] + ".json")

    def test_resume_matches_original_mne_audit_byte_for_byte_in_both_scopes(self):
        self.seed("S001R03.edf", "S001R04.edf", "S001R01.edf")
        source_before = {p.name: p.read_bytes() for p in self.cache.iterdir()}
        with patch.object(study, "check_mne", wraps=study.check_mne) as second_reader:
            with self.assertRaisesRegex(ValueError, "incomplete"):
                self.run_stream(fetch=True, limit=2)
            self.assertFalse(list(self.state.glob("*.mjs")))
            self.assertEqual(second_reader.call_count, 2)
            self.assertEqual(self.download.call_count, 1)
            full = self.run_stream(fetch=True)
            self.assertEqual(self.run_stream(verify_only=True), full)
            self.assertEqual(self.run_stream(fetch=True), full)
            self.assertEqual(second_reader.call_count, 14)
        self.assertEqual({p.name: p.read_bytes() for p in self.cache.iterdir()}, source_before)
        self.assertEqual((full["files"], full["cacheFiles"], full["streamedFiles"]), (14, 3, 11))
        self.assertEqual(self.download.call_count, 11)
        self.assertEqual(len({args.args[0] for args in self.download.call_args_list}), 11)
        for scope, expected in self.expected.items():
            self.assertEqual((self.state / (scope + ".mjs")).read_bytes(), expected)
            audit = (self.state / (scope + ".audit.json")).read_bytes()
            self.assertEqual(json.loads(audit)["evidenceSha256"], stream.digest(expected))
            self.assertNotIn(b"S001", audit)
            self.assertNotIn(str(self.cache).encode(), audit)
        self.assertFalse(list(self.state.glob("*.edf")))
        self.assertLess(sum(p.stat().st_size for p in self.state.iterdir()), 65536)
        self.assertTrue(all(p.stat().st_mode & 0o077 == 0 for p in self.state.iterdir()))

    def test_reject_cached_or_streamed_corruption_and_never_fall_back_on_digest_error(self):
        name = self.imagery[0]
        (self.cache / name).write_bytes(b"irrelevant")
        with self.assertRaisesRegex(ValueError, "digest"):
            self.run_stream(fetch=True)
        self.download.assert_not_called()
        (self.cache / name).unlink()
        self.download.side_effect = lambda *_: b"corrupt"
        with self.assertRaisesRegex(ValueError, "digest"):
            self.run_stream(fetch=True)
        self.assertEqual(self.download.call_count, 1)
        self.assertFalse(list(self.state.glob("*.edf.json")))
        self.assertFalse(list(self.state.glob("*.mjs")))

    def test_reject_corrupt_counter_before_fetch_and_recheck_schema_even_with_valid_tag(self):
        path = self.offline_partial()
        raw = path.read_bytes()
        path.write_bytes(raw.replace(b"cache", b"other"))
        with self.assertRaisesRegex(ValueError, "integrity"):
            self.run_stream(fetch=True)
        for change in (lambda r: r.update(method="0"*64), lambda r: r.update(source="0"*64),
                       lambda r: r.update(file=self.imagery[1]), lambda r: r.update(spare="unexpected"),
                       lambda r: r["quality"].update(samples=1), lambda r: r["quality"].update(seconds=True),
                       lambda r: r["quality"].update(flaggedSeconds=69),
                       lambda r: r["replay"].update(rawError=-1.0), lambda r: r["replay"].update(controls=0)):
            row = json.loads(raw)["payload"]
            change(row)
            path.write_bytes(stream.signed(row, (self.state / stream.KEY).read_bytes()))
            with self.assertRaises(ValueError):
                self.run_stream(fetch=True)
        self.download.assert_not_called()

    def test_rehash_saved_source_and_enforce_method_binding_and_key(self):
        self.offline_partial()
        name = self.imagery[0]
        (self.cache / name).write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "digest"):
            self.run_stream(fetch=True)
        self.seed(name)
        with patch.object(study, "PROTOCOL", "0" * len(study.PROTOCOL)), self.assertRaisesRegex(ValueError, "reconstruction"):
            self.run_stream(fetch=True)
        (self.state / stream.KEY).unlink()
        with self.assertRaisesRegex(ValueError, "original integrity key"):
            self.run_stream(fetch=True)
        self.download.assert_not_called()

    def test_byte_exact_imagery_gate_precedes_full_network_and_scope_outputs(self):
        self.seed(*self.imagery)
        with patch.object(stream, "IMAGERY_SHA", "0"*64), self.assertRaisesRegex(ValueError, "imagery report"):
            self.run_stream(fetch=True)
        self.download.assert_not_called()
        self.assertFalse(list(self.state.glob("*.mjs")))

    def test_verify_rebuilds_reports_and_never_repairs_missing_artifacts(self):
        self.seed(*self.imagery)
        result = self.run_stream(scope="imagery")
        self.assertEqual(result, self.run_stream(scope="imagery", verify_only=True))
        audit = self.state / "imagery.audit.json"
        audit.write_bytes(b"{}")
        with self.assertRaises(ValueError):
            self.run_stream(scope="imagery", verify_only=True)
        self.assertEqual(audit.read_bytes(), b"{}")
        audit.unlink()
        with self.assertRaisesRegex(ValueError, "Missing saved"):
            self.run_stream(scope="imagery", verify_only=True)
        self.assertFalse(audit.exists())
        self.assertEqual(result, self.run_stream(scope="imagery"))
        (self.state / (self.imagery[-1] + ".json")).unlink()
        with self.assertRaisesRegex(ValueError, "without complete"):
            self.run_stream(fetch=True)
        self.download.assert_not_called()

    def test_exclusive_lease_unsafe_paths_and_linked_files(self):
        with stream.lease(self.cache, self.state, False):
            with self.assertRaises(BlockingIOError):
                self.run_stream()
        with self.assertRaises(ValueError):
            stream.run(self.cache, self.cache / "state")
        self.assertFalse((self.cache / "state").exists())
        self.state.chmod(0o755)
        with self.assertRaises(ValueError):
            self.run_stream()
        self.state.chmod(0o700)
        name = self.imagery[0]
        (self.cache / name).symlink_to(self.cache / study.source.INDEX)
        with self.assertRaises(OSError):
            self.run_stream(fetch=True)
        (self.cache / name).unlink()
        saved = self.offline_partial()
        os.link(saved, self.cache / "linked")
        with self.assertRaisesRegex(ValueError, "Unsafe"):
            self.run_stream(fetch=True)
        self.download.assert_not_called()

    def test_recover_interrupted_write_without_publishing_partial_record(self):
        with self.assertRaisesRegex(ValueError, "incomplete"):
            self.run_stream()
        self.seed(self.imagery[0])
        with patch.object(stream.os, "replace", side_effect=OSError("interrupted")), self.assertRaises(OSError):
            self.run_stream()
        self.assertFalse(list(self.state.glob("*.edf.json")))
        self.assertTrue((self.state / stream.STAGE).exists())
        with self.assertRaisesRegex(ValueError, "recovery"):
            self.run_stream(verify_only=True)
        self.offline_partial()
        self.assertFalse((self.state / stream.STAGE).exists())
        self.assertEqual(len(list(self.state.glob("*.edf.json"))), 1)

    def test_second_reader_error_never_saves_counters_or_persistent_edf(self):
        self.seed(self.imagery[0])
        def failure(path, **kwargs):
            link = Path(path)
            self.assertTrue(link.is_symlink())
            self.assertRegex(os.readlink(link), r"^/proc/self/fd/\d+$")
            self.assertEqual(link.read_bytes(), self.data[self.imagery[0]])
            raise ValueError("reader error")

        with patch.object(stream.mne.io, "read_raw_edf", side_effect=failure), self.assertRaisesRegex(ValueError, "reader error"):
            self.run_stream()
        self.assertEqual({p.name for p in self.state.iterdir()}, {stream.KEY, stream.BINDING})

    def test_only_transient_download_failure_retries(self):
        self.download.side_effect = [OSError("interrupted"), ValueError("Incomplete download"), b"ok"]
        with patch.object(stream, "sleep") as wait:
            self.assertEqual(stream.transfer("S001R01.edf", "f"*64), b"ok")
            self.assertEqual(wait.call_count, 2)
        self.download.side_effect = ValueError("Release digest mismatch")
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            stream.transfer("S001R01.edf", "f"*64)
        self.assertEqual(self.download.call_count, 4)


if __name__ == "__main__":
    unittest.main()
