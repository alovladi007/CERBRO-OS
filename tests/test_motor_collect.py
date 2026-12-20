"""No network or participant files needed. Use the real reduction loader with synthetic payloads."""
from contextlib import ExitStack
from hashlib import sha256
import gzip
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import motor_collect as collect


class CollectTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.inputs = [Path(stack.enter_context(TemporaryDirectory())) for _ in range(2)]
        self.root = Path(stack.enter_context(TemporaryDirectory()))
        self.names = collect.mr.NAMES[:4]
        self.checks = {n: sha256(n.encode()).hexdigest() for n in self.names}
        stack.enter_context(patch.object(collect.mr, "release", return_value=self.checks))
        stack.enter_context(patch.object(collect, "PIN", sha256(b"index").hexdigest()))
        for i, source in enumerate(self.inputs):
            (source/collect.INDEX).write_bytes(b"index")
            for name in self.names[i:i+2]:
                self.store(source, name)

    def store(self, folder, name, value=7):
        data = json.dumps(dict(version=collect.mr.version(), source=self.checks[name],
                               audit={"value": value}, rows=[])).encode()
        path = folder/(name+".json.gz")
        path.write_bytes(gzip.compress(sha256(data).digest()+data))
        return path

    def test_overlapping_reductions_and_restart(self):
        self.assertEqual(collect.collect(self.root, self.inputs),
                         dict(verified=3, created=3, remaining=1, repeatedCopies=1, complete=False))
        self.assertEqual(collect.collect(self.root, self.inputs)["created"], 0)
        self.store(self.inputs[0], self.names[3])
        self.assertTrue(collect.collect(self.root, self.inputs)["complete"])
        self.store(self.inputs[0], self.names[0], 42)
        with self.assertRaisesRegex(ValueError, "Conflicting"):
            collect.collect(self.root, self.inputs)
        name = self.names[0]
        self.assertEqual(collect.mr.load(self.root, name, self.checks[name])["audit"]["value"], 7)

    def test_rejects_damaged_or_unsafe_copy_and_leaves_prior_progress(self):
        path = self.store(self.inputs[1], self.names[1])
        path.write_bytes(gzip.compress(b"broken"))
        with self.assertRaisesRegex(ValueError, "Corrupt"):
            collect.collect(self.root, self.inputs)
        self.assertEqual(len(list(self.root.glob("*.gz"))), 1)
        path.unlink()
        path.symlink_to(self.inputs[0]/path.name)
        with self.assertRaisesRegex(ValueError, "unsafe"):
            collect.collect(self.root, self.inputs)

    def test_no_mixed_writers_or_repeated_paths(self):
        with collect.locked(self.inputs[0], True), self.assertRaises(BlockingIOError):
            collect.collect(self.root, self.inputs)
        with self.assertRaisesRegex(ValueError, "distinct"):
            collect.collect(self.inputs[0], self.inputs)


if __name__ == "__main__":
    unittest.main()
