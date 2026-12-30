"""Boundary controls for the offline phantom replay. No kit required for routine CI."""
from hashlib import sha256
from pathlib import Path
import json
import sys
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import phantom_steps as steps


class StepTests(unittest.TestCase):
    def test_full_support_edges_polarity_and_invariant_baseline(self):
        signal = np.full((1024, 2), -55., dtype=np.float64)
        signal[128:896, 0] += 25
        signal[300:650, 1] -= 100
        expected = [(128, 0, 1), (300, 1, -1), (650, 1, 1), (896, 0, -1)]
        self.assertEqual(steps.detect(signal, np.array([20, 90])), expected)
        self.assertEqual(steps.detect(signal + 100, np.array([20, 90])), expected)
        self.assertEqual(steps.detect(signal, np.array([25, 100])), [])

    def test_suppression_is_channel_specific_and_prefers_larger_then_earlier(self):
        series = np.zeros((260, 2))
        series[0, :] = -1
        series[128, 0] = 1
        series[129, 0] = -1
        series[100, 1] = 2
        self.assertEqual(steps.peaks(series, np.zeros(2)), [(128, 0, -1), (228, 1, 1), (257, 0, -1)])
        series[7, 0] = np.inf
        with self.assertRaises(ValueError):
            steps.peaks(series, np.zeros(2))

    def test_one_to_one_matches_sign_timing_and_channel(self):
        events = [(436, 0, 1), (497, 0, 1), (503, 0, 1), (900, 1, -1), (900, 0, 1), (965, 0, -1)]
        self.assertEqual(steps.measure(events, 0, 50, (500, 900)), (5, [3]))
        self.assertEqual(steps.measure(events, 0, -50, (500, 900)), (5, [0]))
        self.assertEqual(steps.measure(events[:1], 0, 50, (500, 900)), (0, [64]))
        self.assertIsNone(steps.summarize([(1, [])])["maxErrorSamples"])

    def test_receipt_reconciles_primary_and_amplitude_groups(self):
        steps.source_operator()
        raw = (ROOT / "docs/PHANTOM-STEPS-RESULTS.json").read_bytes()
        self.assertEqual(sha256(raw).hexdigest(), "f28b6cc66c893b9a592aa7705edc78a39215812f74a05c33efc1e41136cd05ed")
        r = json.loads(raw)
        self.assertEqual(r["implementationSha256"], steps.fingerprint(Path(steps.__file__)))
        self.assertEqual(r["planSha256"], steps.PLAN)
        self.assertEqual(r["priorSha256"], steps.PRIOR)
        self.assertEqual(r["primary"]["extra"], 816)
        self.assertEqual(r["primary"]["maxErrorSamples"], 0)
        self.assertEqual(r["unmodified"]["detections"], sum(r["unmodified"]["perChannel"]))
        for key in ("both", "clean", "matched", "missed", "edges", "extra", "scenarios"):
            self.assertEqual(sum(group[key] for group in r["byMagnitudeUv"].values()), r["allSteps"][key])
        self.assertEqual(sum(v["flagged"] for v in r["otherChanges"].values()), 18)
        self.assertEqual(steps.serialize(r), raw)


if __name__ == "__main__":
    unittest.main()
