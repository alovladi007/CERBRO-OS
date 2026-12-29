"""The release gate can be tested without opening a signal or loading a network."""
from copy import deepcopy
from hashlib import sha256
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_development_join as join


def point(n):
    return dict(fits=n//40, pairs=n//80, completedEpochs=n, checkpointEpochs=n%40,
                missingFits=20-n//40-int(n%40>0))


def receipt(a, b):
    return dict(prior=point(a), current=point(b), fold=2, newEpochs=b-a, complete=b == 800,
                elapsedMillis=1000, processCpuMillis=600, peakKiB=100)


def inventory():
    return dict(schema="cerbro-recovery-v1", partialFits=0, savedEpochs=0, remainingEpochs=0, absentFits=0,
                completed=dict(schema="cerbro-fit-audit-v1", expected=100, verified={"pre":50, "post":50},
                               protocol="fixture", pairedByFold=[10]*5, complete=True))


class Join(unittest.TestCase):
    def test_pins(self):
        self.assertEqual(join.DRIVER, sha256((ROOT/"scripts/eeg_development_block.py").read_bytes()).hexdigest())
        self.assertEqual(join.PRIOR, sha256((ROOT/"docs/EEG-RESTART-REHEARSAL.json").read_bytes()).hexdigest())

    def test_stops_and_gaps(self):
        data = join.timings([receipt(59, 451), receipt(490, 800)], 2)
        self.assertEqual(data["epochsWithoutTiming"], 98)
        self.assertEqual(data["epochsWithTiming"], 702)
        self.assertEqual(data["recordedCpuMillis"], 1200)
        self.assertEqual(data["largestRecordedProcessKiB"], 100)
        self.assertEqual(join.timings([receipt(0, 800)], 2)["epochsWithTiming"], 800)
        for cases in ([], [receipt(0, 799)], [receipt(0, 59), receipt(58, 800)],
                      [dict(receipt(0, 800), fold=True)], [dict(receipt(0, 800), newEpochs=799)],
                      [dict(receipt(0, 800), complete=1)], [dict(receipt(0, 800), elapsedMillis=-1)],
                      [dict(receipt(0, 800), prior=dict(point(0), fits=False))]):
            with self.assertRaises(ValueError):
                join.timings(cases, 2)

    def test_inventory(self):
        self.assertTrue(join.complete(inventory())["complete"])
        for name in ["absentFits", "remainingEpochs", "savedEpochs", "partialFits"]:
            with self.assertRaises(ValueError):
                join.complete(dict(inventory(), **{name:1}))
        for data in ({"verified":{"pre":51,"post":49}}, {"complete":False}, {"pairedByFold":[9,11,10,10,10]}):
            item = inventory()
            item["completed"].update(data)
            with self.assertRaises(ValueError):
                join.complete(item)

    def test_independent_readers(self):
        audit = join.complete(inventory())
        for schema, tol in (("cerbro-numpy-replay-v1", 1e-6), ("cerbro-validation-replay-v1", 1e-12)):
            r = dict(deepcopy(audit), schema=schema, trainingSha256="x", tolerance=tol, maxAbsoluteError=tol)
            check = lambda x: join.validate_replay(x, audit, schema, tol, "x")
            self.assertEqual(check(r)["maxAbsoluteError"], tol)
            for field in [{"tolerance":1}, {"maxAbsoluteError":tol*1.01}, {"trainingSha256":"z"},
                          {"maxAbsoluteError":float("nan")}, {"maxAbsoluteError":False}, {"schema":"other"},
                          {"complete":False}, {"verified":{"pre":49,"post":50}}]:
                with self.assertRaises(ValueError):
                    check(dict(r, **field))

    def test_files(self):
        with TemporaryDirectory() as tmp:
            p = Path(tmp)
            a, b = p/"a", p/"b"
            a.mkdir()
            b.mkdir()
            join.distinct([a, b])
            with self.assertRaises(ValueError):
                join.distinct([a, b, a/"output"])
            for i in range(50):
                for key in ("pre", "post"):
                    path = (a if i < 10 else b)/f"{key}-{6100+i}.npz"
                    path.write_bytes(path.name.encode())
                    path.chmod(0o600)
            original = join.fingerprint([a,b])
            self.assertEqual(original, join.fingerprint([b,a]))
            path.write_bytes(b"changed")
            self.assertNotEqual(original, join.fingerprint([a,b]))
            path.chmod(0o644)
            with self.assertRaises(ValueError):
                join.fingerprint([a,b])
            path.chmod(0o600)
            os.link(path, p/"alias")
            with self.assertRaises(ValueError):
                join.fingerprint([a,b])
            path.unlink()
            with self.assertRaises(ValueError):
                join.fingerprint([a,b])
            path.symlink_to(p/"alias")
            with self.assertRaises(ValueError):
                join.fingerprint([a,b])


if __name__ == "__main__":
    unittest.main()
