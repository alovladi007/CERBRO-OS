"""Synthetic participant and contrast checks for cue-balanced transfer."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import history_transfer as ht


class HistoryTransfer(unittest.TestCase):
    def test_whole_cluster_sampling_with_replacement(self):
        np.testing.assert_array_equal(ht.samples([3, 1, 2], np.array([2, 0, 2])), [4, 5, 0, 1, 2, 4, 5])
        for bad in ([0, -1, 1], [1, 2], [0, 1, 3]):
            with self.assertRaises(ValueError):
                ht.samples([3, 1, 2], np.array(bad))
        with self.assertRaisesRegex(ValueError, "order"):
            ht.verify_groups(dict(imagery={"a": [], "b": []}, execution={"b": [], "a": []}))

    def test_contrasts_keep_participants_paired(self):
        values = np.array([[[.6, .7], [.7, .7]], [[.4, .6], [.5, .5]]])
        effects = ht.effects(values)
        np.testing.assert_allclose(effects["within"], [.1, 0])
        np.testing.assert_allclose(effects["cross"], [.1, -.1])
        np.testing.assert_allclose(effects["shift"], [-.2, -.1])
        np.testing.assert_allclose(effects["interaction"], [0, -.1], atol=1e-12)

    def test_recompute_mass_after_resampling(self):
        rng = np.random.default_rng(8164)
        def person(repeats):
            rows = []
            for y in (-1, 1):
                for prev in [0, -y]+[y]*repeats:
                    x = rng.normal(size=(3, 10, 12))
                    rows.append(dict(label=y, sequence=[prev, 1], spatial=x @ x.transpose(0, 2, 1)))
            return rows
        people = [person(n) for n in (2, 4, 7, 9)]
        fit = ht.Fit(people)
        test = ht.eeg.column([person(6)], "spatial")
        chosen = np.array([3, 3, 0, 2])
        repeated = [people[i] for i in chosen]
        expected = ht.Fit(repeated).predict(test, np.arange(4), check=True)
        np.testing.assert_array_equal(fit.predict(test, chosen), expected)
        fit.previous[:] = 0
        with self.assertRaisesRegex(ValueError, "Empty training"):
            fit.predict(test, chosen)

    def test_refit_count_and_tie_tolerance(self):
        s = ht.summary(np.tile([-1e-13, 1e-13, -.25, .5], 250))
        self.assertEqual((s["positive"], s["negative"], s["tied"]), (250, 250, 500))
        self.assertEqual(s["interval"], [-.25, .5])
        with self.assertRaises(ValueError):
            ht.summary(np.zeros(999))


if __name__ == "__main__":
    unittest.main()
