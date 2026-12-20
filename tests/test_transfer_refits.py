"""Generated groups only. Check interrupted draws against the frozen implementation."""
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import transfer_refits as replay


class Refits(unittest.TestCase):
    def test_resume_preserves_rng_and_both_cohort_draws(self):
        rng = np.random.default_rng(712)
        def person(n):
            data = []
            for i in range(n):
                a = rng.normal(size=(3, 10, 10))
                c = a @ a.transpose(0, 2, 1)
                data.append(dict(label=2*(i%2)-1, post=rng.normal(size=3),
                                 spatial=c/np.trace(c, axis1=1, axis2=2)[:, None, None]))
            return data
        training = [person(n) for n in (8, 11, 16, 9)]
        target = [person(n) for n in (9, 5, 12)]
        with TemporaryDirectory() as tmp, patch.object(replay, "TOTAL", 40), patch.object(replay, "BLOCK", 10):
            path = Path(tmp)/"draws"
            partial = replay.run(training, target, path, 1)
            self.assertEqual(len(partial), 10)
            with self.assertRaises(ValueError):
                replay.intervals(partial)
            paused = replay.run(training, target, path, 2, lambda: True)
            np.testing.assert_array_equal(paused, partial)
            complete = replay.run(training, target, path, 3)
            direct = replay.run(training, target, Path(tmp)/"direct", 4)
            np.testing.assert_array_equal(direct, complete)
            expected = replay.study.refit_intervals(training, target, iterations=40)
            self.assertEqual(expected, replay.intervals(complete))
            with self.assertRaises(ValueError):
                replay.run(training, target[::-1], path, 1)
            data = bytearray(path.read_bytes())
            data[100] ^= 1
            path.write_bytes(data)
            with self.assertRaises(ValueError):
                replay.run(training, target, path, 1)

    def test_release_verified_day_before_next_open(self):
        from io import BytesIO
        opened = []
        def verified(root, name):
            if opened:
                self.assertTrue(opened[-1][1].closed)
            stream = BytesIO(b"generated")
            opened.append((name, stream))
            return stream
        def load(stream, simplify_cells):
            self.assertFalse(stream.closed)
            self.assertTrue(simplify_cells)
            return {"data": [{"trial": []}]+[{}]*6}
        def one(block, audit):
            audit["hand"] += 8
            return [{"label": y} for y in [-1,1]*4]
        with patch.object(replay.study.graz_fetch, "verified", verified), patch.object(
                replay.study, "loadmat", load), patch.object(replay.study, "graz_run", one):
            days, audit = replay.target_days(Path("."))
        self.assertEqual([name for name, _ in opened], [f"A0{i}{d}.mat" for d in "TE" for i in range(1,10)])
        self.assertTrue(all(stream.closed for _,stream in opened))
        self.assertEqual(audit["hand"], 18*48)
        self.assertEqual([len(d) for d in days.values()], [9,9])
        with patch.object(replay.study.graz_fetch, "verified", verified), patch.object(
                replay.study, "loadmat", return_value={"data": [{}]*5}):
            with self.assertRaises(ValueError):
                replay.single_day(Path("."), "T", 1, {})
        self.assertTrue(opened[-1][1].closed)

    def test_refuse_link(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)/"link"
            path.symlink_to(Path(tmp)/"missing")
            with self.assertRaises(ValueError):
                replay.read(path, "tag")
