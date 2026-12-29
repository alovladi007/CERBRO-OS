"""Independent checks of the fixed repeat-session rule, with an optional release replay."""
from hashlib import sha256
import json
from math import floor, fsum
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import state_replay as s


def literal_losses(data, reverse=False, scale=1.0):
    """Scalar reference independent of the vectorized forecast and score functions."""
    rows = [a[::-1] if reverse else a for a in data]
    losses, shifts = [], []
    for person, scans in enumerate(rows):
        history = scans[:-1]
        errors = [[], [], [], []]
        differences = []
        for edge, value in enumerate(scans[-1]):
            observed = scale*float(value)
            recent = float(history[-1][edge])
            personal = fsum(row[edge] for row in history)/len(history)
            peers = fsum(other[0][edge] for j, other in enumerate(rows) if j!=person)/(len(rows)-1)
            combined = (fsum(row[edge] for row in history)+peers)/(len(history)+1)
            differences.append(observed-personal)
            for column, estimate in zip(errors, (personal,recent,peers,combined)):
                column.append((observed-estimate)**2)
        losses.append([fsum(column)/len(column) for column in errors])
        shifts.append(fsum(differences)/len(differences))
    return losses, shifts


def quantile(values, p):
    ordered = sorted(values)
    index = p*(len(values)-1)
    lo = floor(index)
    return ordered[lo]+(ordered[lo+1]-ordered[lo])*(index-lo)


def published():
    text = (ROOT/"web/lib/state-replay.mjs").read_text(encoding="utf-8")
    return json.JSONDecoder().raw_decode(text.split("export const STATE_REPLAY = ",1)[1])[0]


class Replay(unittest.TestCase):
    def setUp(self):
        data = np.random.default_rng(27)
        self.data = [data.normal(size=(sessions,8)) for sessions in (3,2,5,4)]
        self.draws = data.integers(0,4,size=(131,4))

    def check_summary(self, row, losses, shifts, draws):
        means = [fsum(values)/len(losses) for values in zip(*losses)]
        for j, name in enumerate(("history","recent","peers","combined")):
            self.assertAlmostEqual(means[j], row["mse"][name], places=12)
            if name=="combined":
                continue
            comparison = row["vs"][name]
            self.assertAlmostEqual(1-means[-1]/means[j], comparison["gain"], places=12)
            ratios = [1-fsum(losses[i][-1] for i in draw)/fsum(losses[i][j] for i in draw)
                      for draw in draws]
            expected = [quantile(ratios,p) for p in (.025,.975)]
            np.testing.assert_allclose(expected,comparison["conditional95"],atol=1e-12,rtol=0)
        changes = [v[-1]-v[0] for v in losses]
        counts = dict(lower=sum(x < -1e-12*means[0] for x in changes),
                      tied=sum(abs(x) <= 1e-12*means[0] for x in changes),
                      higher=sum(x > 1e-12*means[0] for x in changes))
        self.assertEqual(counts,row["comparedWithHistory"])
        self.assertAlmostEqual(fsum(shifts)/len(shifts),row["meanShift"],places=12)
        self.assertAlmostEqual(fsum(map(abs,shifts))/len(shifts),row["meanAbsoluteShift"],places=12)

    def test_all_scenarios_against_scalar_reference(self):
        result = s.analyze(self.data,self.draws)
        for key, scale in (("forward",1), ("reverse",1), ("scaleUp",1.1), ("scaleDown",.9)):
            with self.subTest(key=key):
                losses, shifts = literal_losses(self.data,reverse=key=="reverse",scale=scale)
                self.check_summary(result[key],losses,shifts,self.draws)

    def test_all_targets_are_isolated_before_forecasting(self):
        for reverse in (False,True):
            before, targets = s.partition(self.data,reverse)
            changed = [x.copy() for x in self.data]
            for x in changed:
                x[0 if reverse else -1] += 1e10
            after, withheld = s.partition(changed,reverse)
            self.assertTrue(np.all(targets!=withheld))
            for name in before:
                np.testing.assert_array_equal(before[name],after[name])

    def test_peer_reference_excludes_self_and_uses_exactly_one_scan_per_peer(self):
        before = s.forecasts(self.data)
        self.data[2][0] += 1e20
        self.data[0][1:] += 5000
        after = s.forecasts(self.data)
        np.testing.assert_array_equal(before["peers"][2], after["peers"][2])
        self.assertFalse(np.allclose(after["peers"][0], before["peers"][0]))
        np.testing.assert_allclose(after["peers"][2],sum(self.data[i][0] for i in (0,1,3))/3)

    def test_ties_and_undefined_baselines(self):
        estimates = s.forecasts([np.ones((1,3)) for _ in self.data])
        row = s.summarize(estimates,np.zeros((4,3)),self.draws)
        self.assertEqual(row["comparedWithHistory"],dict(lower=0,higher=0,tied=4))
        with self.assertRaisesRegex(ValueError,"Undefined"):
            s.summarize(estimates,np.ones((4,3)),self.draws)
        with self.assertRaisesRegex(ValueError,"Undefined"):
            target = np.ones((4,3))
            target[0] += 1
            s.summarize(estimates,target,np.ones((1,4),int))

    def test_invalid_inputs(self):
        for x in ([self.data[0]], [self.data[1],self.data[2][:1]],
                  [self.data[1],self.data[0][:,:-1]],
                  [self.data[1],np.full((2,8),np.nan)]):
            with self.assertRaises(ValueError):
                s.partition(x)
        estimates, held = s.partition(self.data)
        with self.assertRaises(ValueError):
            s.person_errors(estimates,held[:-1])
        for draws in (self.draws[:-1,:-1],self.draws[:0],self.draws-1,self.draws+1,
                      self.draws.astype(float)):
            with self.assertRaisesRegex(ValueError,"Invalid participant draws"):
                s.summarize(estimates,held,draws)
        self.data[1][-1,0] = np.inf
        with self.assertRaisesRegex(ValueError,"held-out"):
            s.partition(self.data)

    def test_untrusted_archive_fails_before_decoding(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"eeg-fmri_connectomes_desikan.zip"
            path.write_bytes(b"bad")
            with self.assertRaisesRegex(ValueError,"inconsistent archive"):
                s.load_group(Path(tmp),"desikan")
            pin = dict(bytes=3,sha256=sha256(b"abc").hexdigest())
            with patch.object(s,"manifest",return_value={path.name:pin}):
                with self.assertRaisesRegex(ValueError,"digest"):
                    s.load_group(Path(tmp),"desikan")

    def test_protocol_or_identity_changes_abort(self):
        with patch.object(s,"PLAN_SHA256","0"*64):
            with self.assertRaisesRegex(ValueError,"protocol"):
                s.run(None)
        archives = [(["person A"],{},"0"*64), (["person B"],{},"1"*64)]
        with patch.object(s,"load_group",side_effect=archives):
            with self.assertRaisesRegex(ValueError,"order differs"):
                s.run(None)

    @unittest.skipUnless(os.environ.get("STATE_REPLAY_DIR"),"Optional release check")
    def test_primary_from_pinned_archive_via_scalar_reference(self):
        root = s.private(Path(os.environ["STATE_REPLAY_DIR"]))
        _, groups, digest = s.load_group(root,"desikan")
        report = published()
        self.assertEqual(digest,report["sourceSha256"]["desikan"])
        losses, shifts = literal_losses(groups["fmri"])
        draws = np.random.Generator(np.random.PCG64(3905106)).integers(0,26,size=(10000,26))
        self.check_summary(report["results"]["desikan"]["fmri"]["forward"],losses,shifts,draws)


if __name__ == "__main__":
    unittest.main()
