"""Synthetic tests, without EDF downloads or participant records."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import cross_task as ct
import motor_release as mr
import cross_task_stability as sensitivity


def synthetic_edf():
    header = bytearray(b" "*(256*66))
    header[184:192] = b"16896   "
    header[236:244] = b"2       "
    header[252:256] = b"65  "
    header[1280:1296] = b"EDF Annotations "
    header[256+216*65:256+224*65] = b"160     "*64+b"8       "
    return bytes(header)+bytes(4*(64*160+8))


class MotorTransferTest(unittest.TestCase):
    def test_layout_and_complete_partition(self):
        covered = [j for t in ct.TASKS.values() for runs in t.values() for j in runs]
        self.assertEqual(sorted(covered), list(range(3, 15)))
        self.assertEqual(len(set(mr.NAMES)), 1526)
        edf = synthetic_edf()
        self.assertEqual(mr.samples(edf), 2*64*160)
        with self.assertRaises(ValueError):
            mr.samples(edf[:-1])

    def test_private_reduction_rejects_modified_or_wrong_inputs(self):
        data = synthetic_edf()
        digest = hashlib.sha256(data).hexdigest()
        with tempfile.TemporaryDirectory() as tmp:
            root, name = Path(tmp), "S001R01.edf"
            with self.assertRaises(ValueError):
                mr.store(root, name, digest, data[:-1])
            mr.store(root, name, digest, data)
            self.assertEqual(mr.load(root, name, digest)["audit"]["samples"], 20480)
            with self.assertRaises(ValueError):
                mr.load(root, name, "0"*64)
            path = root/(name+".json.gz")
            path.write_bytes(path.read_bytes()[:-4])
            with self.assertRaises((ValueError, OSError, EOFError)):
                mr.load(root, name, digest)
            path.unlink()
            path.symlink_to(root/"other")
            with self.assertRaises(ValueError):
                mr.load(root, name, digest)

    def test_repeated_person_eligibility_and_grouping(self):
        runs = (5, 9, 13)
        rows = [dict(run=r, label=l) for r in runs for l in (-1, 1) for _ in range(3)]
        self.assertTrue(ct.eligible(rows, runs))
        self.assertFalse(ct.eligible(rows[:-1], runs))
        self.assertFalse(ct.eligible(rows, (3, 7, 11)))
        people = {k: k for k in ct.eeg.baseline.SUBJECTS}
        keep = set(people)-{"S003", "S005"}
        train, test = ct.split(people, keep)
        self.assertEqual(set(train), keep & ct.eeg.baseline.TRAIN)
        self.assertEqual(set(test), keep - ct.eeg.baseline.TRAIN)
        with self.assertRaises(ValueError):
            ct.split(people, keep | {"unknown"})

    def test_counts_and_unequal_recall(self):
        y = np.array([-1]*4+[1]*4)
        a = y*np.tile([1, -1, 1, -1], 2)
        b = y*np.tile([1, 1, -1, -1], 2)
        self.assertEqual(ct.paired(y, a, b), [[1]*4]*2)
        self.assertEqual(ct.paired(y, -y, y), [[0, 4, 0, 0]]*2)
        with self.assertRaises(ValueError):
            ct.paired(y, a, b*0)
        held = [[{"label": l} for l in [-1, 1]], [{"label": l} for l in [-1, 1, 1, 1, 1, 1]]]
        truth = ct.eeg.column(held, "label")
        pred = np.r_[truth[:2], -truth[2:]]
        routes = {"cross": dict.fromkeys(ct.MODELS, pred), "within": dict.fromkeys(ct.MODELS, truth)}
        result = ct.evaluate(held, routes, np.array([[0, 0], [0, 1], [1, 1]]))
        self.assertEqual(result["shift"]["mean"], -.5)
        self.assertEqual(result["shift"]["declined"], 1)
        self.assertEqual(result["shift"]["cells"], [[1, 0, 1, 0], [1, 0, 5, 0]])

    def test_transition_weights_exclude_first_cue(self):
        trials = [dict(label=side, sequence=[previous, 2 if previous else 1])
                  for side in (-1, 1) for previous in (0, side, -side, -side, -side)]
        pred = np.array([-row["sequence"][0] or row["label"] for row in trials])
        scores = sensitivity.transitions([trials], dict.fromkeys(ct.MODELS, pred))
        self.assertEqual(scores["history"]["equal"], .5)
        self.assertEqual(scores["history"]["observed"], .75)
        self.assertEqual(scores["history"]["cells"]["first"], [[1, 1], [1, 1]])

    def test_independent_prediction_and_no_target_fit(self):
        rng = np.random.default_rng(41)
        def cov():
            x = rng.normal(size=(3, 10, 16))
            v = x @ x.transpose(0, 2, 1)
            return v / np.trace(v, axis1=1, axis2=2)[:, None, None]
        def rows(n):
            return [dict(spatial=cov(), earlySpatial=cov(), sequence=[rng.choice([-1,1]), i+1],
                         label=1 if i % 2 else -1) for i in range(n)]
        train, test = [rows(40)], [rows(12)]
        people = [rows(31), rows(39), rows(45)]
        chosen = np.array([0, 2, 0])
        weighted = sensitivity.Spatial(people, [test]).decisions(chosen)
        explicit = ct.predict([people[j] for j in chosen], test)["post"]
        np.testing.assert_array_equal(weighted, explicit)
        controls = sensitivity.recalls(test)
        self.assertAlmostEqual(controls(weighted)[0],
                               ct.eeg.mi.balanced(ct.eeg.mi.matrix(test[0], explicit)))
        a = ct.predict(train, test)
        for row in test[0]:
            row["label"] *= -1
        b = ct.predict(train, test+[rows(10)])
        for name in ct.MODELS:
            np.testing.assert_array_equal(a[name], b[name][:12])


if __name__ == "__main__":
    unittest.main()
