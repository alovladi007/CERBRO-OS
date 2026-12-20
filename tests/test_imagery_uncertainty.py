"""Cross-language checks use artificial grouped counts, never EEG files."""
import json
from pathlib import Path
import subprocess
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import imagery_uncertainty as boot

NODE = """
import {readFileSync} from 'node:fs';
import {resampleCounts} from './web/lib/imagery-uncertainty.mjs';
console.log(JSON.stringify(resampleCounts(JSON.parse(readFileSync(0,'utf8')))));
"""


class PairedUncertainty(unittest.TestCase):
    def test_weighted_totals_agree_with_individual_draws(self):
        for n in (20, 43):
            rng = np.random.default_rng(455+n)
            clusters = {name: rng.integers(1, 4, (n, 4)).tolist() for name in boot.study.METHODS}
            rows = [{key: v[i] for key, v in clusters.items()} for i in range(n)]
            result = boot.estimate(clusters)
            out = subprocess.check_output(["node", "--input-type=module", "-e", NODE],
                cwd=boot.study.ROOT, input=json.dumps(rows), text=True)
            boot.confirm(json.loads(out), result)
            self.assertTrue((boot.bootstrap_weights(n).sum(axis=1) == n).all())
            self.assertEqual(set(result), {"participants", "estimates", "schema", "seed", "draws"})

    def test_pooled_ratios_and_failure_modes(self):
        rows = [[1, 3, 2, 4]]*20
        clusters = {name: rows for name in boot.study.METHODS}
        result = boot.estimate(clusters)
        for key, point in zip(boot.METRICS, (3/7, 2/3, .5, .1), strict=True):
            row = result["estimates"]["timing"][key]
            self.assertEqual(row, dict(estimate=point, bootstrap95=[point, point]))
        for invalid in ([[0, 1, 0, 3]], [[2, 0, 2, 0]], [[0, -1, 2, 1]],
                        [[8, 5, 6, 1]], [[1., 2., 3., 4.]], [[1, 2, 3]]):
            with self.assertRaises(ValueError):
                boot.estimate({**clusters, "personalization": invalid*20})
        for bad in (False, float("nan"), .3, [1], {"id": "private"}):
            with self.assertRaises(ValueError):
                boot.confirm(bad, .2)
