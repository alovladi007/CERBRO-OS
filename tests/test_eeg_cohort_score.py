"""Offline tests for isolated scoring. No training or acquisition paths."""
from copy import deepcopy
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_cohort_score as score
import eeg_reference_replay as published


class IsolatedScoring(unittest.TestCase):
    def test_original_reference_inputs(self):
        score.locked()
        files = published.main_files()
        main, cho = json.loads(files["transfer"]), json.loads(files["cho"])
        scorer = SimpleNamespace(
            eeg=SimpleNamespace(PROTOCOL=main["protocol"],
                                graz_fetch=SimpleNamespace(LOCK=ROOT/"scripts/graz-2a.lock.json")),
            cho=SimpleNamespace(PROTOCOL=cho["protocol"],
                                cho_fetch=SimpleNamespace(LOCK=ROOT/"scripts/cho-2017.lock.json")))
        for cohort in ["source","graz","cho"]:
            expected, hashes = score.approved_reference(cohort, scorer)
            self.assertEqual((expected["participants"], expected["trials"]), score.DESIGN[cohort])
            self.assertEqual(hashes, published.published()["main"])
        scorer.eeg.PROTOCOL = "modified"
        with self.assertRaisesRegex(ValueError, "protocol"):
            score.approved_reference("graz", scorer)

    def test_spatial_reproduction(self):
        baseline = json.loads(published.main_files()["transfer"])["sourceTest"]["models"]["spatial"]
        score.check_comparator(deepcopy(baseline), baseline)
        for change in ({"above":30}, {"confusion":[[597,374],[409,538]]},
                       {"balancedAccuracy":float("nan")}, {"bootstrap95":baseline["bootstrap95"][::-1]}):
            with self.assertRaises(ValueError):
                score.check_comparator(dict(baseline, **change), baseline)

    def test_bijection(self):
        a,b = [{"post":[1.,2.]}],[{"post":[3.,4.]}]
        self.assertEqual(score.aligned([a,b],[b,a]),[b,a])
        for held, other in (([a,a],[a,b]),([a,b],[a,a]),([a,b],[a]),([a], [b])):
            with self.assertRaises(ValueError):
                score.aligned(held,other)

    def test_two_original_source_orders(self):
        reference = json.loads(published.main_files()["transfer"])["sourceTest"]["models"]["spatial"]
        encoder = published.module("encoder-evaluation")["studies"]["source"]["models"]["spatial"]
        self.assertNotEqual(reference["bootstrap95"],encoder["bootstrap95"])
        self.assertEqual(reference["confusion"],encoder["confusion"])
        with self.assertRaisesRegex(ValueError, "estimate"):
            score.check_comparator(encoder, reference)
        a,b,c = [1],[2],[3]
        self.assertEqual(score.transfer_indices([a,b,c],[c,a,b]),[1,2,0])
        with self.assertRaisesRegex(ValueError, "bijective"):
            score.transfer_indices([a,b,c],[c,a,a])

    def test_both_intervals_replay_in_their_own_participant_order(self):
        import numpy as np
        def interval(values, draws):
            return np.quantile(values[draws].mean(axis=1), [.025,.975]).tolist()
        eeg = SimpleNamespace(mi=SimpleNamespace(interval=interval),
                              accuracy=lambda m: np.diagonal(m,axis1=1,axis2=2).sum(axis=1)/20)
        matrices = np.array([[[i,10-i],[10-i,i]] for i in range(11)])
        order = [9,1,5,10,0,6,8,2,3,7,4]
        expected = score.spatial_summary(eeg, matrices, list(range(11)))
        shuffled = score.spatial_summary(eeg, matrices[order], list(range(11)))
        self.assertNotEqual(expected["bootstrap95"], shuffled["bootstrap95"])
        corrected = score.spatial_summary(eeg, matrices[order], np.argsort(order).tolist())
        self.assertEqual(expected, corrected)
        with self.assertRaisesRegex(ValueError, "permutation"):
            score.spatial_summary(eeg, matrices, [0]*11)

    def test_incomplete_replay_stops_before_access(self):
        args = SimpleNamespace(first_join="a", second_join="b", phys="would_read", cohort="source")
        with patch.object(score, "verify_receipts", side_effect=ValueError("blocked")), \
                patch.object(score, "load_group") as load:
            with self.assertRaisesRegex(ValueError, "blocked"):
                score.evaluate(args)
            load.assert_not_called()

    def test_separate_receipts_required(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp).resolve()
            a,b = folder/"a", folder/"b"
            receipt = dict(schema="cerebro-development-join-v1", epochs=4000, pairsByFold=[10]*5,
                           verified={"pre":50,"post":50}, evaluatedTestPeople=0)
            def write(path, obj):
                path.write_bytes(published.canonical(obj))
                path.chmod(0o600)
            write(a, receipt)
            os.link(a,b)
            with self.assertRaises(ValueError):
                score.verify_receipts(a,b)
            b.unlink()
            write(b,receipt)
            self.assertEqual(score.verify_receipts(a,b),receipt)
            write(b,dict(receipt,epochs=3999))
            with self.assertRaises(ValueError):
                score.verify_receipts(a,b)
            write(a,dict(receipt,epochs=3999))
            with self.assertRaises(ValueError):
                score.verify_receipts(a,b)


if __name__ == "__main__":
    unittest.main()
