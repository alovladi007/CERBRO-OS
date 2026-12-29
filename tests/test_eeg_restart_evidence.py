"""Check only the published EEG restart summary and code. No inputs, fits or training."""
from datetime import datetime
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import eeg_restart_rehearsal as runner

RUNNER = "96e4d01ec27a9184655d2a8a41708394d330f76436ad1287a550b03ff4595adb"
ORIGINAL = "491ee456c0356974bd4b3457fba39cc78dec1e2226eecd376f24ed39a8bece05"
RECHECK = "bb76dc8c556a8d3b2e0fb88f2fa5932fbfad535281cf161af8527ff804ee15c4"


class PublicRestart(unittest.TestCase):
    def setUp(self):
        self.raw = (ROOT / "docs" / "EEG-RESTART-REHEARSAL.json").read_bytes()
        self.report = json.loads(self.raw)

    def test_published_bytes_match_both_outputs_and_frozen_runner(self):
        self.assertEqual(sha256(Path(runner.__file__).read_bytes()).hexdigest(), RUNNER)
        sources = sha256()
        for name in sorted(runner.SOURCES):
            data = (ROOT / "scripts" / (name + ".py")).read_bytes()
            sources.update(name.encode() + b"\0" + sha256(data).digest())
        self.assertEqual(sources.hexdigest(), runner.IMPLEMENTATION)
        self.assertEqual(sha256(self.raw).hexdigest(), RECHECK)
        original = dict(self.report)
        del original["recheckTiming"]
        raw = (json.dumps(original, allow_nan=False, indent=2, sort_keys=True) + "\n").encode()
        self.assertEqual(sha256(raw).hexdigest(), ORIGINAL)

    def test_summary_has_only_group_checks_and_consistent_times(self):
        r = self.report
        self.assertEqual(set(r), {"schema", "completedPaths", "designSlots", "firstObservedResumeEpoch",
                                  "pauseAfter", "selectedEpochIdentical", "validationBitsIdentical",
                                  "stateDigestIdentical", "tensorsIdentical", "numpyError", "torchError",
                                  "originalTimings", "recheckTiming"})
        self.assertEqual(r["schema"], "cerebro-restart-result-v1")
        self.assertEqual((r["designSlots"], r["completedPaths"], r["tensorsIdentical"]), (1, 2, 21))
        for k in ("selectedEpochIdentical", "validationBitsIdentical", "stateDigestIdentical"):
            self.assertIs(r[k], True)
        self.assertTrue(0 <= r["torchError"] <= 1e-12 and 0 <= r["numpyError"] <= 1e-6)
        self.assertEqual((r["pauseAfter"], r["firstObservedResumeEpoch"]), (runner.PAUSE, runner.PAUSE+1))
        phases = [*r["originalTimings"], r["recheckTiming"]]
        self.assertEqual([p["stage"] for p in phases], [*runner.STAGES, "verify"])
        previous = None
        for p in phases:
            runner.timing({"timing": p}, p["stage"])
            start, stop = [datetime.fromisoformat(p[k].replace("Z", "+00:00")) for k in ("startedAt", "stoppedAt")]
            self.assertTrue(start < stop and (previous is None or previous <= start))
            self.assertTrue(p["cpuMillis"] > 0 and 0 < p["peakKiB"] < runner.RSS_LIMIT)
            self.assertAlmostEqual((stop-start).total_seconds()*1000, p["wallMillis"], delta=2)
            if p["stage"] == "resume":
                gap = p["stopToLaunchMillis"]
                self.assertAlmostEqual((start-previous).total_seconds()*1000, gap, delta=2)
                self.assertTrue(gap < p["stopToObservedCheckpointMillis"] < gap+p["wallMillis"])
            previous = stop


if __name__ == "__main__":
    unittest.main()
