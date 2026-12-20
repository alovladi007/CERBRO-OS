"""Independent replay checks on generated participant-level confusion matrices."""
from copy import deepcopy
from hashlib import sha256
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_replay as replay
import sleep_study as study


class SleepReplay(unittest.TestCase):
    def test_full_bootstrap_and_all_paired_contrasts(self):
        rng = np.random.default_rng(906)
        support = rng.integers(8, 60, (11, 5))
        matrices = {method: np.stack([[rng.multinomial(n, rng.dirichlet(np.ones(5))) for n in counts]
                                    for counts in support]) for method in replay.METHODS}
        expected = study.summarize(matrices)
        observed = replay.summary(matrices)
        base = dict(folds=[], protocol="test", featuresSha256="fixture")
        reference = dict(**base, schema="cerbro-sleep-cassette-v1", full=expected, sleepContext=expected)
        result = dict(**base, full=observed, sleepContext=deepcopy(observed))
        replay.compare(result, reference)
        result["sleepContext"]["models"]["eog"]["bootstrap95"]["kappa"][1] += .0001
        with self.assertRaises(AssertionError):
            replay.compare(result, reference)
        matrices["progress"][0, 1, 3] += 1
        with self.assertRaises(ValueError):
            replay.summary(matrices)

    def test_reassemble_nights_in_fold_order(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/"index").write_bytes(b"generated")
            ids = [f"SC4{i:02}" for i in range(78)]
            order = sorted(ids, key=lambda k: sha256(("cerbro-sleep-v1|"+k).encode()).hexdigest())
            pairs = {}
            expected = np.zeros((78,5,5), dtype=int)
            features, outputs = [], [bytearray() for _ in range(5)]
            for i, key in enumerate(ids):
                rank = order.index(key)
                for night in range(2 if i < 75 else 1):
                    name = key+str(night)
                    pairs[name] = {"PSG": ("", name)}
                    n = 5+night
                    y = np.arange(n)%5
                    row = dict(x=np.zeros((n,3,12)), y=y, progress=np.arange(n)/n,
                               window=np.arange(n)<5, audit=np.array([n,0,0,0]))
                    features.append(row)
                    np.savez(root/(name+".npz"), **row)
                    pred = (y+i+night)%5
                    outputs[rank%5].extend(pred.astype("u1").tobytes())
                    np.add.at(expected[rank],(y,pred),1)
            for fold, data in enumerate(outputs):
                for method in replay.METHODS:
                    path = root/f"fixture-{fold}-{method}.pred"
                    path.write_bytes(sha256(data).digest()+data)
            lock = root/"lock"
            lock.write_text(study.fingerprint(features))
            with patch.object(replay,"LOCK",lock), patch.object(replay,"cache_id",return_value="fixture"), \
                 patch.object(replay.release,"inventory",return_value=pairs):
                actual, folds = replay.collect(root)
                np.testing.assert_array_equal(actual["full"]["eeg"], expected)
                self.assertEqual(actual["sleepContext"]["eog"].sum(), 153*5)
                self.assertEqual(sum(f["people"] for f in folds), 78)
                self.assertEqual(sum(f["epochs"] for f in folds), expected.sum())
                lock.write_text("invalid")
                with self.assertRaisesRegex(ValueError, "Feature digest"):
                    replay.collect(root)

    def test_prediction_gate(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            path = root / "prediction"
            with self.assertRaisesRegex(ValueError, "Incomplete prediction"):
                replay.collect(root)
            data = bytes(range(5))
            path.write_bytes(sha256(data).digest()+data)
            np.testing.assert_array_equal(replay.read_predictions(path), np.arange(5))
            for invalid in (sha256(data).digest()+data[::-1], sha256(b"X").digest()+b"X"):
                path.write_bytes(invalid)
                with self.assertRaises(ValueError):
                    replay.read_predictions(path)

    def test_zero_predictions_for_a_stage(self):
        matrix = np.zeros((5,5), dtype=int)
        matrix[:,0] = np.arange(1,6)
        values = replay.scores(matrix)
        self.assertAlmostEqual(values["balanced"], .2)
        self.assertAlmostEqual(values["kappa"], 0.)
        self.assertAlmostEqual(values["macroF1"], .025)
        with self.assertRaises(ValueError):
            replay.scores(np.zeros_like(matrix))
