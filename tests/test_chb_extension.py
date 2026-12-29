"""Generated acquisition/restart tests and optional private offline replay of the original 30."""
from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
from io import StringIO
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import chb_extension as ext
import chb_extension_export as export


def record(i, person=7, event=True):
    digest = sha256(str(i).encode()).hexdigest()
    return ext.Record("test-private-" + str(i), digest, "f"*64 if event else None, 640,
                      ((100, 200),) if event else (), person, False)


def generated_row(rec, lock):
    return dict(key=ext.key_for(rec, lock), calibration=None,
                summary=dict(bytes=1000000, seconds=640, channels=6, samples=640*256*6,
                             summarySeconds=640, clockShiftSeconds=0, qualitySeconds=600, readySeconds=530,
                             warmupSeconds=60, unreadyAfterWarmup=50, checkedChannelSeconds=60),
                timing=dict(markerDifferences=0, maximumMarkerShiftSamples=0),
                metrics=dict(alarms=0, matched=0, missed=len(rec.events), events=len(rec.events),
                             falseAlarms=0, latencies=[]))


class Extension(unittest.TestCase):
    def test_priority_round_robin_and_digest_order(self):
        records = [record(0, 9, False), record(1, 7), record(2, 8), record(3, 7), record(4, 7),
                   record(5, 9), record(6, 8, False), record(7, 7, False), record(8, 8, False)]
        ordered = list(ext.order(records))
        self.assertEqual(ordered, list(ext.order(tuple(reversed(records)))))
        self.assertEqual(set(records), set(ordered))
        self.assertEqual([r.person for r in ordered], [7, 8, 9, 7, 7, 7, 8, 9, 8])
        self.assertEqual([bool(r.events) for r in ordered], [True]*5+[False]*4)
        ranks = [sha256(("cerebro-chb-extend-1|"+r.digest).encode()).hexdigest()
                 for r in ordered if r.person == 7 and r.events]
        self.assertEqual(ranks, sorted(ranks))

    def test_private_storage_rejects_unexpected_data_lock_drift_and_replacements(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            rec = record(1)
            lock = dict(method={}, threshold=ext.THRESHOLD)
            row = generated_row(rec, lock)
            path = folder / (rec.digest+".json")
            payload = dict(binding="a", receipt=row)
            ext.original.save(path, payload)

            def read(binding="a", previous=None):
                return ext.reread(folder, (rec,), previous or {}, lock, binding)

            self.assertEqual(read(), {rec.digest: row})
            with self.assertRaises(ValueError):
                ext.original.save(path, payload)
            with self.assertRaises(ValueError):
                read("b")
            with self.assertRaises(ValueError):
                read(previous={rec.digest: row})
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                read()
            path.chmod(0o600)
            (folder/"extra").symlink_to(path)
            with self.assertRaises(ValueError):
                read()
            (folder/"extra").unlink()
            path.write_bytes(path.read_bytes()+b" ")
            with self.assertRaises(ValueError):
                read()
            row["metrics"]["privateEvent"] = "never save"
            with self.assertRaises(ValueError):
                ext.check_row(row, rec, lock)
            with self.assertRaises(ValueError):
                ext.distinct(folder, folder/"nested")

    def test_transfer_failure_does_not_supply_a_result_and_retry_uses_each_receipt_once(self):
        first, second = record(1), record(2, 8, False)
        records = first, second
        info, lock = dict(test=True), dict(method={}, threshold=ext.THRESHOLD)
        attempts = []

        def snapshot(metadata, source, folder):
            return records, {}, lock, info, ext.reread(folder, records, {}, lock, ext.original.fingerprint(info))

        def one(rec, _lock, _scratch):
            attempts.append(rec)
            if len(attempts) == 1:
                raise OSError("do not print the path " + rec.path)
            return generated_row(rec, lock)

        with TemporaryDirectory() as tmp, patch.object(ext, "provenance", return_value=info), \
                patch.object(ext, "snapshot", side_effect=snapshot), patch.object(ext, "frame", return_value=records), \
                patch.object(ext, "one", side_effect=one), patch.object(ext, "sleep", side_effect=RuntimeError("unexpected wait")), \
                patch.object(Path, "exists", autospec=True, side_effect=lambda p: os.path.exists(p) and str(p)!="/proc/meminfo"), \
                redirect_stdout(StringIO()) as output, redirect_stderr(StringIO()) as err:
            folder = Path(tmp)
            def acquire(limit=None, deadline=float("inf")):
                return ext.acquire(folder, folder, folder, folder, 1, limit, deadline)
            self.assertFalse(acquire(deadline=0))
            self.assertFalse(attempts)
            self.assertFalse(acquire())
            self.assertEqual(attempts, [first, second])
            self.assertEqual(len(list(folder.iterdir())), 1)
            self.assertIn("transfer", err.getvalue())
            self.assertTrue(acquire(limit=1))
            self.assertTrue(acquire())
            self.assertEqual(attempts, [first, second, first])
            lines = output.getvalue().splitlines()
            self.assertEqual(json.loads(lines[-1])["verified"], 2)
            for rec in records:
                for sensitive in (rec.digest, rec.path):
                    self.assertNotIn(sensitive, output.getvalue()+err.getvalue())

    def test_reporter_defaults_to_coverage_only_until_complete(self):
        self.assertEqual(len(export.implementation()), 3)
        incomplete = dict(complete=False, results=dict(frame={}, verified={}, missing={}, counts={"matched": 1}))
        mode = os.umask(0o077)
        try:
            with patch.object(export,"aggregate",return_value=incomplete):
                for option in ([], ["--private-interim"]):
                    with patch.object(sys,"argv",["export", "a", "b", "c"] + option), redirect_stdout(StringIO()) as stream:
                        self.assertEqual(export.main(), 2)
                    body = json.loads(stream.getvalue())
                    self.assertEqual("results" in body, bool(option))
                    self.assertNotIn("counts",body)
        finally:
            os.umask(mode)

    @unittest.skipUnless(os.getenv("CHB_SIGNAL_DIR") and os.getenv("CHB_ANNOTATIONS_DIR"),
                         "optional private 44-file evidence and authorized text inventory")
    def test_original_pairs_replay_without_any_new_download(self):
        with TemporaryDirectory() as tmp, patch.object(ext.original, "download", side_effect=AssertionError):
            body = export.aggregate(Path(os.environ["CHB_ANNOTATIONS_DIR"]), Path(os.environ["CHB_SIGNAL_DIR"]), Path(tmp))
        result = body["results"]
        self.assertFalse(body["complete"])
        self.assertEqual(result["verified"]["files"], 30)
        self.assertEqual(result["missing"]["files"], 443)
        self.assertEqual(result["verified"]["positiveFiles"], 15)
        self.assertEqual(result["missing"]["events"], 111)
        self.assertEqual(result["sensitivityBounds"], [4/128, 115/128])
        self.assertTrue(all(x is None for x in result["endpoints"].values()))
        self.assertEqual(result["counts"]["prior"], result["counts"]["all"])
        for token in ("latencies", "chb01", "chb02", "patient", ".edf", "chb99"):
            self.assertNotIn(token, json.dumps(body))


if __name__ == "__main__":
    unittest.main()
