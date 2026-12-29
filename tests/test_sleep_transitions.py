from pathlib import Path
import sys
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import sleep_transitions as study


class TransitionTests(unittest.TestCase):
    def test_excluded_neighbors_and_night_boundaries(self):
        y = np.array([0, 1, 1, 2, 2, 1, 4], dtype=np.int8)
        grid = np.array([1, 2, 3, 6, 7, 8, 10])
        progress = (grid + .5) / 11
        group, prior = study.position_groups(y, progress, 11)
        np.testing.assert_array_equal(group, [2, 0, 1, 2, 1, 0, 2])
        np.testing.assert_array_equal(prior, [-1, 0, 1, -1, 2, 2, -1])
        eeg, combined = y.copy(), y.copy()
        eeg[[1, 6]] = 3
        combined[[5, 6]] = 3
        joint, matrices, transitions = study.night(y, progress, 11, eeg, combined)
        np.testing.assert_array_equal(joint.sum(axis=1), [[0, 1, 1, 0], [2, 0, 0, 0], [2, 0, 0, 1]])
        self.assertEqual(transitions[0, 1, 1], 1)
        self.assertEqual(transitions[2, 1, 2], 1)
        self.assertEqual(transitions.sum(), 4)
        self.assertEqual(matrices.sum(), 2 * len(y))
        self.assertEqual(study.position_groups(y[-1:], np.array([.5]), 1)[0][0], 2)

    def test_invalid_grid_and_unknown_codes_rejected(self):
        for values in ([0, .75], [.25, .25], [.75, .25], [.25, .76], [.25, np.nan]):
            with self.assertRaises(ValueError):
                study.position_groups(np.array([1, 0]), np.array(values), 2)
        with self.assertRaises(ValueError):
            study.position_groups(np.array([0, -1]), np.array([.25, .75]), 2)

    def test_participant_means_do_not_pool_long_nights(self):
        a = np.zeros((22, 3, 5, 4), dtype=np.int64)
        a[:11, 0, 1, 1] = 100
        a[11:, 0, 1, 2] = 1
        a[:, 1, 2, 2] = 1
        a[:, 2, 1, 1] = 400
        results = study.paired_effects(a)
        self.assertEqual(results["change"]["value"], 0)
        self.assertEqual(results["stable"]["bootstrap95"], [-1, -1])
        self.assertEqual(results["changeMinusStable"]["value"], 1)
        self.assertEqual(results, study.paired_effects(a))
        a[1, 0] = 0
        with self.assertRaises(ValueError):
            study.paired_effects(a)

    def test_reconciliation_requires_joint_and_all_four_matrices(self):
        y = np.arange(5, dtype=int)
        joint, matrices, transitions = study.night(y, (y + .5) / 5, 5, y, y)
        totals = {k: np.eye(5, dtype=np.int64) for k in study.linear.GROUPS}
        reference = {"scopes": {"full": {
            "models": {k: {"confusion": m.tolist()} for k, m in totals.items()},
            "paired": {"stages": [dict(zip(study.FIELDS, [1, 0, 0, 0])) for _ in y]}
        }}}
        counts = np.zeros((22, 3, 5, 4), dtype=np.int64)
        counts[0] = joint
        study.reconcile(reference, counts, matrices, transitions, totals)
        for array in [counts, matrices, transitions, *totals.values()]:
            array.flat[0] += 1
            with self.assertRaises(ValueError):
                study.reconcile(reference, counts, matrices, transitions, totals)
            array.flat[0] -= 1

    def test_published_transfer_release(self):
        ref = study.committed()
        self.assertEqual(ref["plan"], study.transfer.PLAN)
        self.assertEqual(ref["scopes"]["full"]["paired"]["windows"], 39835)
