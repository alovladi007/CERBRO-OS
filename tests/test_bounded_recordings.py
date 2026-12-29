"""Resource stops must preserve the original study's replay and retry behavior."""
from contextlib import redirect_stdout, ExitStack
from hashlib import sha256
from io import StringIO
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import bounded_recordings as b


def record(i):
    return b.study.Record("fixture", sha256(str(i).encode()).hexdigest(), None, 1, (), 7, False)


class Guards(unittest.TestCase):
    def test_window(self):
        records = tuple(map(record, range(15)))
        for pos, n in ((-1, 1), (0, 13), (0, 0), (15, 1), (14, 2), (1.0, 1), (True, 1)):
            with self.assertRaises(ValueError):
                b.select(records, pos, n)
        self.assertEqual(b.select(records, 2, 12), tuple(b.study.order(records))[2:14])

    def test_reserves(self):
        class Location:
            def __init__(self, dev):
                self.dev = dev

            def stat(self):
                return SimpleNamespace(st_dev=self.dev, st_uid=b.os.getuid(), st_mode=0o700)

            def is_symlink(self):
                return False
        for dev, fs, disk, scratch, mem in ((1, "tmpfs", 800, 800, 1800), (2, "ext4", 800, 800, 1800),
                                           (2, "tmpfs", 512, 800, 1800), (2, "tmpfs", 800, 511, 1800),
                                           (2, "tmpfs", 800, 800, 1199), (2, "tmpfs", 800, 800, 1800)):
            with patch.object(b.subprocess, "check_output", return_value=fs), \
                    patch.object(b.shutil, "disk_usage", side_effect=[
                        SimpleNamespace(free=disk << 20), SimpleNamespace(free=scratch << 20)]), \
                    patch.object(b, "memory", return_value=mem << 20):
                if (dev, fs, disk, scratch, mem) == (2, "tmpfs", 800, 800, 1800):
                    b.check_space(Location(1), Location(dev))
                else:
                    with self.assertRaises(b.ResourceStop):
                        b.check_space(Location(1), Location(dev))

    def test_limits_and_exclusive_receipt(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            with self.assertRaises(ValueError):
                b.store(folder, record(1), {"junk":"x"*4096}, "a")
            self.assertFalse(list(folder.iterdir()))
            b.store(folder, record(1), {}, "a")
            with self.assertRaises(ValueError):
                b.store(folder, record(1), {}, "b")
            self.assertEqual(b.study.original.load(next(folder.iterdir()))["binding"], "a")

    def exercise(self, guards, results):
        records = tuple(map(record, range(6)))
        order = tuple(b.study.order(records))
        row = {"summary":{"samples":12,"bytes":100}}
        rows = {order[1].digest:row}
        with TemporaryDirectory() as tmp, ExitStack() as ctx:
            folder = Path(tmp)
            ctx.enter_context(redirect_stdout(StringIO()))
            ctx.enter_context(patch.object(b, "check_space", side_effect=guards))
            ctx.enter_context(patch.object(b.study, "snapshot", return_value=(records, {}, {}, {}, rows)))
            ctx.enter_context(patch.object(b.study, "frame", return_value=records))
            ctx.enter_context(patch.object(b.study, "provenance", return_value={}))
            reader = ctx.enter_context(patch.object(b.study, "reread", return_value=rows))
            one = ctx.enter_context(patch.object(b.study, "one", side_effect=[r or row for r in results]))
            persist = ctx.enter_context(patch.object(b, "store"))
            ctx.enter_context(patch.object(b.signal, "setitimer"))
            output = b.run(folder, folder, folder, folder, 1, 3, 10)
            self.assertTrue(reader.called)
            self.assertEqual(persist.call_count, output["saved"])
            self.assertEqual([call.args[0] for call in one.call_args_list], list(order[2:2+one.call_count]))
            return output

    def test_stop_before_start_and_after_decode(self):
        for guards, attempts in (([b.ResourceStop("low")], 0), ([None, b.ResourceStop("low")], 1)):
            result = self.exercise(guards, [None])
            self.assertEqual((result["stopped"], result["attempted"], result["saved"]), ("low", attempts, 0))
        result = self.exercise([None], [b.ResourceStop("timeout")])
        self.assertEqual((result["saved"], result["attempted"], result["stopped"]), (0, 1, "timeout"))

    def test_skips_receipts_and_never_extends_slice(self):
        result = self.exercise([None]*4, [None, None])
        self.assertEqual((result["saved"], result["verified"], result["attempted"]), (2, 3, 2))
        result = self.exercise([None]*3, [OSError("private"), None])
        self.assertEqual((result["saved"], result["failures"]), (1, [[2, "transfer"]]))
        self.assertNotIn("private", repr(result))


if __name__ == "__main__":
    unittest.main()
