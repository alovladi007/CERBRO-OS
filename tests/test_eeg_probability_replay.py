"""Generated-only tests of probability replay isolation and chained receipts."""
import json
from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import sys
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_probability_replay as replay
import eeg_restart_rehearsal as prior
import eeg_cohort_score as scorer


def receipts(root):
    paths = SimpleNamespace(first_join=root/"a", second_join=root/"b", first_score=root/"c", second_score=root/"d")
    train = dict(schema="cerebro-development-join-v1", epochs=4000, pairsByFold=[10]*5, pairs=50,
                 verified=dict(pre=50, post=50), evaluatedTestPeople=0, archiveSetSha256="a"*64,
                 developmentPeople=60, developmentTrials=2692, pre6100=dict(identicalTensors=21))
    source = dict(schema="cerebro-single-cohort-v1", cohort="source", implementation=scorer.locked(),
                  fits=100, pairedStarts=50, study=dict(participants=43, trials=1918),
                  developmentReportSha256=replay.digest(replay.raw(train)),
                  developmentSha256=prior.PIN, archiveSetSha256="a"*64)
    for path, data in zip(vars(paths).values(), (train,train,source,source), strict=True):
        prior.write_new(path, data)
        path.chmod(0o600)
    return paths, train, source


def predictions():
    labels = np.array([0, 1, 0, 1, 0])
    owners = np.array([0, 0, 1, 1, 1])
    pre = np.full((50, 5), .5)
    post = np.tile([.1, .9, .3, .4, .6], (50, 1))
    study = dict(participants=2, trials=5, models=dict(
        pre=dict(confusion=[[0,3],[0,2]], balancedAccuracy=.5),
        post=dict(confusion=[[2,1],[1,1]], balancedAccuracy=.625)))
    return labels, owners, {"pre":pre, "post":post}, study


class ProbabilityReplay(unittest.TestCase):
    def test_method_binding(self):
        files, lock = replay.lock()
        self.assertEqual(len(files), 12)
        self.assertRegex(lock, "^[0-9a-f]{64}$")
        with patch.dict(replay.PINS, {replay.PLAN:"0"*64}):
            with self.assertRaises(ValueError):
                replay.lock()

    def test_distinct_canonical_receipts(self):
        with TemporaryDirectory() as folder:
            args, train, test = receipts(Path(folder).resolve())
            self.assertEqual(replay.frozen(args, prior, scorer), (train, test))
            with args.second_score.open("ab") as f:
                f.write(b" ")
            with self.assertRaises(ValueError):
                replay.frozen(args, prior, scorer)
            args.second_score.unlink()
            args.second_score.hardlink_to(args.first_score)
            with self.assertRaises(ValueError):
                replay.frozen(args, prior, scorer)
            args.second_join = args.first_join
            with self.assertRaises(ValueError):
                replay.frozen(args, prior, scorer)

    def test_incomplete_or_unrelated_receipts(self):
        with TemporaryDirectory() as folder:
            args, _, test = receipts(Path(folder).resolve())
            for replacement in (dict(cohort="graz"), dict(archiveSetSha256="d"*64),
                                dict(developmentReportSha256="f"*64), dict(implementation={}),
                                dict(fits=99), dict(study=dict(participants=43,trials=1917))):
                for path in (args.first_score, args.second_score):
                    path.write_bytes(replay.raw({**test, **replacement}))
                with self.assertRaises(ValueError):
                    replay.frozen(args, prior, scorer)

    def test_balanced_accuracy_counts_and_order(self):
        labels, owners, scores, study = predictions()
        measured = replay.validate_labels(labels, owners, scores, study)
        self.assertTrue(np.all(measured["pre"] == .5))
        np.testing.assert_allclose(measured["post"], scores["post"][0])
        bad = deepcopy(study)
        bad["models"]["post"]["balancedAccuracy"] = .6
        with self.assertRaises(ValueError):
            replay.validate_labels(labels, owners, scores, bad)
        with self.assertRaises(ValueError):
            replay.validate_labels(labels, owners, {**scores, "post":scores["post"][:, ::-1]}, study)
        with self.assertRaises(ValueError):
            replay.validate_labels(labels, owners+1, scores, study)

    def test_complete_generated_probability_comparison(self):
        labels, owners, scores, study = predictions()
        # Identical zero signals and a balanced fit give exactly neutral band
        # predictions. All 50 copies of each start have the same probability.
        train = dict(post=np.broadcast_to(np.float32(0), (2692, 1, 10, 320)),
                     y=np.arange(2692)%2, ids=np.arange(2692)%60)
        sample = (np.zeros((5, 10, 320), dtype=np.float32), labels, owners, scores)
        result = replay.compare(train, sample, dict(study=study))
        self.assertEqual(result["bandChecks"]["constantFeatures"], 30)
        self.assertEqual(result["models"]["band"]["brier"], .25)
        after = (.01+(.09+.36+.36)/3)/2
        for model in ("band", "neutral", "pre"):
            self.assertAlmostEqual(result["effects"][model]["gain"], .25-after)
        np.testing.assert_allclose(result["ensemble"]["expected"]["post"], after, atol=1e-15)
        self.assertEqual(sum(result["ensemble"]["subsets"]), 308)
        self.assertEqual(result, json.loads(replay.raw(result)))

    def test_observe_once_and_restore(self):
        operator = SimpleNamespace(predict=lambda x, y, m: m)
        original = operator.predict
        args = SimpleNamespace()
        report = dict(cohort="source")

        def evaluate(_):
            self.assertIs(operator.predict(1, 2, report), report)
            return report

        with patch.object(replay, "capture", return_value=10) as spy:
            result = replay.observe(args, SimpleNamespace(evaluate=evaluate), operator, report)
            self.assertEqual(result, 10)
            spy.assert_called_once_with(1, 2, report)
            self.assertIs(operator.predict, original)
            for callback in (lambda _:report, lambda _:(evaluate(args), evaluate(args)), lambda _:evaluate(args) and {}):
                with self.assertRaises(ValueError):
                    replay.observe(args, SimpleNamespace(evaluate=callback), operator, report)
                self.assertIs(operator.predict, original)

    def test_full_shape_generated_controls(self):
        # Reuse one generated window and local matrix per row to bound memory.
        example = np.zeros((10, 320), dtype=np.float32)
        people = [[dict(label=(-1)**k, after=example, post=k) for k in range(44+(i < 26))]
                  for i in range(43)]
        scores = {k:np.full((50, 1918), .5) for k in ("pre", "post")}
        signals, labels, owners, p = replay.capture(people, people, scores)
        self.assertEqual(signals.shape, (1918, 10, 320))
        self.assertEqual(list(labels[:3]), [1,0,1])
        self.assertEqual(int(owners[-1]), 42)
        scores["pre"][0, 0] = np.nan
        self.assertFalse(np.isnan(p["pre"]).any())
        del signals, p
        with self.assertRaises(ValueError):
            replay.capture(people, people, scores)
        scores["pre"][0, 0] = .5
        people[0][1]["after"] = example.T
        with self.assertRaises(ValueError):
            replay.capture(people, people, scores)


if __name__ == "__main__":
    unittest.main()
