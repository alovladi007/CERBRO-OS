"""Synthetic input only. Check the reported aggregate invariants without source rows."""
from datetime import date
import json
from pathlib import Path
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import human_eeg as h
import emn2_raw as raw
import eeg_replication as replication


class HumanEEG(unittest.TestCase):
    def test_orientation_map_matches_augmented_least_squares(self):
        x = np.random.default_rng(77).normal(size=(14, 2, 5))
        x[-1] *= 100  # held out, must not affect the standardization
        flat = x[:-1].reshape(-1, 5)
        z = (x-flat.mean(0))/flat.std(0)
        design = np.vstack([z[:-1].reshape(-1, 5), np.eye(5)])
        signs = np.where(np.arange(13) % 3, -1, 1)
        target = np.r_[np.outer(signs, [-1, 1]).ravel(), np.zeros(5)]
        w = np.linalg.lstsq(design, target, rcond=None)[0]
        np.testing.assert_allclose(h.ridge_map(x[:-1], x[-1]) @ signs, z[-1] @ w)

    def test_paired_swaps_and_confusion(self):
        x = np.tile([[[-1.], [1.]]], (12, 1, 1))
        result = h.evaluate(x)
        self.assertEqual(result["confusion"], [[12, 0], [0, 12]])
        self.assertLess(result["swapP"], .01)
        self.assertEqual(h.evaluate(x*0)["balancedAccuracy"], .5)
        with self.assertRaises(ValueError):
            h.evaluate(x*np.nan)

    def test_spectral_peak_and_quality(self):
        time = np.arange(18*1024+7)/256
        data = np.tile(np.sin(2*np.pi*9*time)[:, None], (1, 5))
        data[0, 0] = np.nan
        data[1024, 2] = 400
        data[2048:3072, 1] = 0
        qc, values = raw.features(data)
        self.assertEqual((qc["retained"], qc["tail"]), (15, 7))
        self.assertEqual(values["spectral"].reshape(5, 5).argmax(1).tolist(), [1]*5)
        self.assertTrue(np.isfinite(values["covariance"]).all())
        self.assertIsNone(raw.features(data[:-1024])[1])
        self.assertEqual(raw.features(data[:, 4:], individual=True)[0]["retained"], 18)

    def test_integrity(self):
        with self.assertRaises(ValueError):
            h.table(b"changed")
        with self.assertRaises(ValueError):
            raw.cardiac(b"changed", {})
        with self.assertRaises(ValueError):
            raw.manifest({"data": {"latestVersion": {"datasetPersistentId": "other"}}}, {})

    def test_independent_review_and_replay_rejection(self):
        train = np.arange(100.).reshape(10, 2, 5)
        def csv(offset):
            rows = [",".join(["id", "Time", "channel", *h.FEATURES])]
            for i, pair in enumerate(train+offset):
                for t, values in zip(h.TIMES, pair):
                    rows.append(",".join([str(i), t, "PZ", *map(str, values)]))
            return "\n".join(rows).encode()
        b = csv(200)
        review = dict.fromkeys(replication.CLEARANCES, True)
        today = date.today().isoformat()
        review.update(doi="10.9999/fixture", reviewer="fixture", laboratory="fixture", version="v1",
                      reviewedOn=today, expiresOn=today, sha256=h.digest(b),
                      protocolCommit=h.PROTOCOL, license="CC0-1.0")
        result = replication.external(b, review, train)
        self.assertEqual(result["primary"]["participants"], 10)
        for patch in (dict(doi=h.SOURCE.lower()), dict(participantsDisjoint=1),
                      dict(independentInvestigators=False), dict(expiresOn="2000-01-01"),
                      dict(license="unverified"), dict(sha256="b"*64)):
            with self.assertRaises(ValueError):
                replication.external(b, {**review, **patch}, train)
        with self.assertRaises(ValueError):
            replication.external(csv(0), dict(review, sha256=h.digest(csv(0))), train)

    def test_report_invariants(self):
        text = (ROOT / "web/lib/emn2.mjs").read_text()
        d = json.loads(text.split("export const evidence = ")[1].strip()[:-1])
        self.assertEqual((d["sha256"], d["rawSha256"], d["heartSha256"]), (h.DIGEST, raw.RAW, raw.WIDE))
        self.assertEqual(d["allFiles"]["samples"], 1024*d["allFiles"]["windows"] + d["allFiles"]["tail"])
        self.assertEqual(d["timingTests"], 15)
        self.assertEqual(d["primary"]["participants"], 35)
        self.assertEqual([round(v["f"],2) for v in d["interactions"]], [5.98,4.72,4.98,3.59,4.61,5.20])
        for rows in (d["raw"], d["matched"], d["summaryFusion"]["matched"],
                     d["sensitivity"]["raw"], d["sensitivity"]["matched"], [d["primary"]]):
            self.assertEqual(len(set(r["participants"] for r in rows)), 1)
            for r in rows:
                m = np.array(r["confusion"])
                self.assertTrue((m.sum(1) == r["participants"]).all())
                self.assertAlmostEqual(m.trace()/m.sum(), r["balancedAccuracy"])
                self.assertGreaterEqual(r["allTimingHolmP"], r["swapP"])
        self.assertEqual(raw.add_global_check(json.loads(json.dumps(d))), d)
