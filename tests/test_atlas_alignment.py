"""Geometry and matrix indexing tests independent of the browser code."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import verify_atlas_alignment as alignment


class MapChecks(unittest.TestCase):
    def test_direct_projection_invariant_to_additive_endpoint_and_class_effects(self):
        rng = np.random.default_rng(10)
        a, b = [alignment.matrix(12, rng.normal(size=66)) for _ in range(2)]
        offset = rng.normal(size=12)
        changed = a + offset[:, None] + offset[None, :]
        changed[:6, :6] += 5
        changed[6:, 6:] -= .6
        changed[np.arange(6), np.arange(6)+6] += 3
        changed[np.arange(6)+6, np.arange(6)] += 3
        before, after = (alignment.fit(x, b) for x in (a, changed))
        np.testing.assert_allclose(before[:, 2:], after[:, 2:], rtol=0, atol=1e-12)
        self.assertFalse(np.allclose(before[:, 0], after[:, 0]))

    def test_homologous_permutation_commutes_with_projection(self):
        rng = np.random.default_rng(86)
        a, b = [alignment.matrix(14, rng.normal(size=91)) for _ in range(2)]
        x = alignment.fit(a, b)
        expected = []
        for p in alignment.permutations(7, 42317, 16):
            self.assertEqual(sorted(p), list(range(14)))
            self.assertEqual([i+7 for i in p[:7]], p[7:])
            expected.append(alignment.scores(alignment.fit(a[np.ix_(p, p)], b)))
        np.testing.assert_allclose(alignment.replay(x, 7, 42317, 16), expected, rtol=0, atol=1e-12)

    def test_upper_triangle_and_diagonal(self):
        a = alignment.matrix(4, [1, 2, 3, 4, 5, 6])
        np.testing.assert_array_equal(a, [[0, 1, 2, 3], [1, 0, 4, 5], [2, 4, 0, 6], [3, 5, 6, 0]])
        self.assertEqual(len(np.unique(a)), 7)


if __name__ == "__main__":
    unittest.main()
