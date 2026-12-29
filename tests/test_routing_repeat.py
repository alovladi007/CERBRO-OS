"""Generated signal and arithmetic controls for the prespecified routing experiment."""
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import routing_repeat as study


class Repeat(unittest.TestCase):
    def test_frozen_inputs(self):
        pins = study.provenance()
        self.assertEqual(len(pins), 8)
        self.assertEqual(study.PLAN, "9f8b0e5be6de1c91abcbebce7e0f8571f68ba5ce")

    def test_signed_lags_ambiguity_and_bad_input(self):
        x = np.random.default_rng(20).normal(size=(3, 400))
        y = np.stack([np.roll(x[2], -3), np.roll(x[0], 8), x[1]])
        self.assertEqual(study.relative(x, y), [(2, -3), (0, 8), (1, 0)])
        y[0] = x[0]
        self.assertEqual(study.relative(x, y), [None, None, (1, 0)])
        for a in (np.zeros_like(x), np.tile(x[:1], (3, 1))):
            self.assertEqual(study.relative(a, a), [None] * 3)
        for bad in (x[:, :79], x[:, :81], x * np.nan, x * 1e12):
            with self.assertRaises(ValueError):
                study.relative(bad, bad)

    def test_quarters_require_three_votes_not_a_complete_map(self):
        rng = np.random.default_rng(680)
        x = rng.normal(size=(2, 800))
        y = x.copy()
        y[0, :200] = x[1, :200]
        x[0, 400:] *= 10
        y[0, 400:] *= 10
        self.assertEqual(study.relative(x, y)[0], (0, 0))
        y[0, 200:400] = x[1, 200:400]
        self.assertIsNone(study.relative(x, y)[0])

    def test_generated_conditions_agree_with_independent_javascript_and_original(self):
        rng = np.random.default_rng(746)
        with study.comparator() as child:
            for hz in (128, 160):
                x, z = rng.normal(size=(2, 10, 17 * hz)) * 60.
                frames = list(study.conditions(x, z, "a" * 64))
                self.assertEqual(len(frames), 7)
                for name, (ref, cand) in zip(study.SCENARIOS, frames):
                    maps = study.dual(child, ref, cand)
                    self.assertEqual(maps[0], maps[1])
                    checks = study.outcomes(name, maps[1])
                    self.assertEqual(checks["fullyCorrect"], 1, name)
                    self.assertEqual(checks["anyError"], 0)
                    if name in ["fault", "noisy"]:
                        self.assertEqual((checks["swap"], checks["delay"]), (1, 1))
                self.assertTrue(np.array_equal(frames[-1][0][0], frames[-1][0][5]))
                with self.assertRaises(ValueError):
                    list(study.conditions(x, z[:, :-1], "a"*64))

    def test_substitution_conflicts_and_abstention(self):
        truth = [(i, 0) for i in range(10)]
        bad = study.outcomes("substitution", truth)
        self.assertEqual(bad["anyIneligible"], 1)
        self.assertEqual(bad["unaffectedCorrect"], 9)
        self.assertEqual(bad["fullyCorrect"], 0)
        self.assertEqual(study.outcomes("substitution", [None] + truth[1:])["fullyCorrect"], 1)
        self.assertEqual(study.outcomes("differentRun", [None]*10)["fullyCorrect"], 1)
        missed = study.outcomes("fault", [None]*10)
        self.assertEqual((missed["swap"], missed["delay"], missed["fullyCorrect"]), (0, 0, 0))
        self.assertEqual(missed["anyError"], 0)
        self.assertEqual(missed["unresolvedSwap"], 1)
        mixed = study.outcomes("fault", [None] + truth[1:])
        self.assertEqual((mixed["wrongSwap"], mixed["unresolvedSwap"]), (1, 1))
        with self.assertRaises(ValueError):
            study.outcomes("fault", [(0, 1)] * 10)

    def test_person_level_change_and_all_gates(self):
        rows = [[{"swap": int(i < 30)}, {"swap": int(20 <= i < 80)}] for i in range(109)]
        draws = np.array([list(range(109)), [0] * 109, [79] * 109])
        effect = study.contrast(rows, "swap", draws)
        self.assertEqual((effect["absoluteOnly"], effect["relativeOnly"], effect["both"], effect["neither"]),
                         (20, 50, 10, 29))
        self.assertAlmostEqual(effect["changePP"], 3000 / 109)
        manual = [sum(100*(rows[i][1]["swap"] - rows[i][0]["swap"]) for i in ix) / 109 for ix in draws]
        np.testing.assert_allclose(effect["interval95"], np.percentile(manual, [2.5, 97.5]))
        optimal = {task: {name: {"absolute": {"erroneousChannels": 0},
                                  "relative": {"anyError": 0, "erroneousChannels": 0},
                                  "paired": {"swap": {"interval95": [1., 3.], "changePP": 2.}}}
                          for name in study.SCENARIOS} for task in study.RUNS}
        self.assertTrue(all(study.screen(optimal).values()))
        optimal["08"]["fault"]["paired"]["swap"]["interval95"][0] = 0
        optimal["03"]["fault"]["paired"]["swap"]["changePP"] = 0
        optimal["03"]["fault"]["relative"]["erroneousChannels"] = 1
        optimal["08"]["duplicate"]["relative"]["anyError"] = 1
        self.assertFalse(any(study.screen(optimal).values()))


if __name__ == "__main__":
    unittest.main()
