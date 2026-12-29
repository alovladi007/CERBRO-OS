"""The frame and receipts below are generated unit fixtures. No source files, downloads or private data."""
from copy import deepcopy
from dataclasses import replace
from hashlib import sha256
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import chb_extension_report as analysis
from chb_signal_source import Record


def synthetic():
    records, rows = [], {}
    method = dict(methodSha256=analysis.METHOD, software="generated-test-only")
    lock = sha256(b"generated-lock").hexdigest()
    base, extra = divmod(2_083_599-154675, 443)
    for i in range(473):
        digest = sha256(f"generated-{i}".encode()).hexdigest()
        positive = i < 15 or 30 <= i < 107
        annotation = sha256(f"mark-{i}".encode()).hexdigest() if positive else None
        events = ((100, 150),) if positive else ()
        if i < 2 or 30 <= i < 64:
            events += ((200, 230),)
        seconds = 5155 + 25*(i == 0) if i < 30 else base + int(i-30 < extra)
        records.append(Record(f"private-generated-path-{i}", digest, annotation, seconds, events,
                              7+i%15, False))
        shift = {31: 1, 106: -3, 122: 40}.get(i, 0)
        n = seconds + shift
        c = 7 if i%9 == 0 else 8
        summary = dict(seconds=n, channels=c, bytes=4096+n*c*512, samples=n*c*256, summarySeconds=seconds,
                       clockShiftSeconds=shift, qualitySeconds=n-20, readySeconds=n-75,
                       warmupSeconds=60, unreadyAfterWarmup=15, checkedChannelSeconds=((n+63)//64)*c)
        times = [8] if i < 4 else []
        if i >= 30 and i % 5 in (0, 1):
            times = [(-13, 0, 21)[i%3]] * len(events)
        false = int(i > 0) if i < 30 else i%3
        metrics = dict(events=len(events), alarms=false+len(times), matched=len(times),
                       missed=len(events)-len(times), falseAlarms=false, latencies=times)
        rows[digest] = dict(key=dict(edf=digest, annotation=annotation, method=method, lock=lock),
                            summary=summary, calibration=None, metrics=metrics,
                            timing=dict(markerDifferences=int(i == 32), maximumMarkerShiftSamples=11*(i == 32)))
    return tuple(records), rows, frozenset(r.digest for r in records[:30])


def reference(records, rows):
    # Scalar reconstruction using the original order. Do not reuse the vectorized estimator.
    grouped = []
    for person in range(7, 22):
        files = [rows[r.digest] for r in records if r.person == person]
        background = [f for f in files if f["metrics"]["events"] == 0]
        grouped.append(((sum(f["metrics"]["matched"] for f in files), sum(f["metrics"]["events"] for f in files)),
                        (sum(f["metrics"]["falseAlarms"] for f in files), sum(f["summary"]["seconds"] for f in files)),
                        (sum(f["metrics"]["falseAlarms"] for f in background),
                         sum(f["summary"]["seconds"] for f in background))))
    rng = analysis.np.random.default_rng(55291)
    draws = rng.integers(0, 15, size=(10_000, 15)).tolist()
    for column, key in enumerate(("sensitivity", "falseAlarmsPerHour", "negativeFalseAlarmsPerHour")):
        scale = 1 if column == 0 else 3600

        def summary(sample):
            parts = [grouped[p][column] for p in sample]
            return (scale*sum(x for x, _ in parts)/sum(n for _, n in parts),
                    sum(scale*x/n for x, n in parts)/15)

        def limits(values):
            values = sorted(values)
            out = []
            for q in (.025, .975):
                pos = q*9999
                lower = int(pos)
                out.append(values[lower]+(values[lower+1]-values[lower])*(pos-lower))
            return out

        pooled, equal = summary(range(15))
        pool, mean = zip(*(summary(draw) for draw in draws))
        yield key, dict(pooled=pooled, meanParticipant=equal,
                        pooledInterval95=limits(pool), meanParticipantInterval95=limits(mean))


class Extension(unittest.TestCase):
    def setUp(self):
        self.records, self.rows, self.prior = synthetic()

    def remaining(self, *indices):
        skip = {self.records[i].digest for i in indices}
        return {k: v for k, v in self.rows.items() if k not in skip}

    def test_prior_is_reused_once_with_identification_limits_only(self):
        subset = {k: self.rows[k] for k in self.prior}
        with patch.object(analysis, "participant_draws", side_effect=AssertionError):
            data = analysis.report(self.records, subset, self.prior)
        self.assertEqual(data["verified"], dict(files=30, people=15, positiveFiles=15, negativeFiles=15,
                                                 events=17, summarySeconds=154675))
        self.assertEqual(data["missing"]["files"], 443)
        self.assertEqual(data["missing"]["events"], 111)
        self.assertEqual(data["sensitivityBounds"], [4/128, 115/128])
        self.assertEqual(data["counts"]["all"], data["counts"]["prior"])
        self.assertEqual(data["counts"]["additional"]["seconds"], 0)
        self.assertTrue(all(x is None for x in data["endpoints"].values()))
        self.assertIsNone(data["resampling"])
        self.assertIsNone(data["delaySeconds"])

    def test_independent_endpoint_gates_and_event_weighted_bounds(self):
        no_positive = analysis.report(self.records, self.remaining(30), self.prior)
        matched = no_positive["counts"]["all"]["matched"]
        self.assertEqual(no_positive["missing"]["positiveFiles"], 1)
        self.assertEqual(no_positive["sensitivityBounds"], [matched/128, (matched+2)/128])
        self.assertIsNone(no_positive["delaySeconds"])
        self.assertIsNone(no_positive["endpoints"]["sensitivity"])
        self.assertIsNone(no_positive["endpoints"]["falseAlarmsPerHour"])
        self.assertIsNotNone(no_positive["endpoints"]["negativeFalseAlarmsPerHour"])
        no_negative = analysis.report(self.records, self.remaining(471), self.prior)
        self.assertEqual(no_negative["missing"]["negativeFiles"], 1)
        self.assertIsNone(no_negative["sensitivityBounds"])
        self.assertIsNotNone(no_negative["endpoints"]["sensitivity"])
        self.assertIsNone(no_negative["endpoints"]["falseAlarmsPerHour"])
        self.assertIsNone(no_negative["endpoints"]["negativeFalseAlarmsPerHour"])
        times = sorted(t for row in self.rows.values() for t in row["metrics"]["latencies"])
        self.assertEqual(no_negative["delaySeconds"]["early"], sum(t < 0 for t in times))
        self.assertEqual(no_negative["delaySeconds"]["simultaneous"], times.count(0))
        self.assertAlmostEqual(no_negative["delaySeconds"]["mean"], sum(times)/len(times))
        self.assertEqual(no_negative["delaySeconds"]["matched"], len(times))
        self.assertGreater(no_negative["delaySeconds"]["early"], 0)

    def test_complete_coverage_uses_edf_seconds_and_scalar_reference(self):
        with patch.object(analysis, "participant_draws", wraps=analysis.participant_draws) as sampler:
            data = analysis.report(self.records, self.rows, self.prior)
        sampler.assert_called_once_with()
        self.assertEqual(data["missing"]["files"], 0)
        self.assertEqual(data["frame"], data["verified"])
        self.assertEqual(data["counts"]["prior"]["events"], 17)
        self.assertEqual(data["counts"]["additional"]["events"], 111)
        exposure = data["exposure"]
        self.assertEqual(exposure["summarySeconds"], 2_083_599)
        self.assertEqual(exposure["seconds"], 2_083_637)
        self.assertEqual(exposure["seconds"], data["counts"]["all"]["seconds"])
        self.assertEqual(exposure["clockDiscrepancies"], 3)
        self.assertEqual(exposure["markerDifferences"], 1)
        self.assertEqual(exposure["maximumMarkerShiftSamples"], 11)
        self.assertEqual(exposure["warmupSeconds"], 60*473)
        self.assertEqual(exposure["qualitySeconds"], exposure["seconds"]-20*473)
        self.assertEqual(exposure["readySeconds"], exposure["seconds"]-75*473)
        self.assertEqual(exposure["unreadyAfterWarmup"], 15*473)
        self.assertEqual(exposure["samples"], sum(row["summary"]["samples"] for row in self.rows.values()))
        self.assertEqual(data["resampling"]["seed"], 55291)
        self.assertEqual(data["resampling"]["draws"], 10_000)
        for endpoint, expected in reference(self.records, self.rows):
            values = data["endpoints"][endpoint]
            for field in expected:
                analysis.np.testing.assert_allclose(values[field], expected[field], rtol=1e-12, atol=1e-12)
        reversed_rows = dict(reversed(list(self.rows.items())))
        self.assertEqual(data, analysis.report(self.records[::-1], reversed_rows, self.prior))

    def test_bootstrap_disagreement_stops_output(self):
        indices, weights = analysis.participant_draws()
        weights[:, [0, 1]] = weights[:, [1, 0]]
        with self.assertRaisesRegex(ValueError, "counts disagree"):
            analysis.estimate([(i, i+1) for i in range(15)], 1, (indices, weights))
        with self.assertRaisesRegex(ValueError, "resampling disagrees"):
            analysis.interval(analysis.np.zeros(10_000), analysis.np.ones(10_000))
        with self.assertRaisesRegex(ValueError, "denominator"):
            analysis.estimate([(0, 0)]*15, 1, (indices, weights))

    def test_no_private_receipt_or_person_level_details(self):
        data = analysis.report(self.records, self.rows, self.prior)
        text = json.dumps(data, allow_nan=False)
        for rec in self.records:
            self.assertNotIn(rec.digest, text)
            if rec.annotation:
                self.assertNotIn(rec.annotation, text)
        for token in ("private-generated", "latencies", "generated-test-only", "person", "lock",
                      self.rows[self.records[0].digest]["key"]["lock"]):
            self.assertNotIn('"'+token+'"' if token in ("lock", "person") else token, text)
        self.assertEqual(set(data), {"frame", "verified", "missing", "counts", "exposure",
                                     "sensitivityBounds", "endpoints", "delaySeconds", "resampling"})

        def assert_aggregate(value):
            if isinstance(value, dict):
                for item in value.values():
                    assert_aggregate(item)
            if isinstance(value, list):
                self.assertEqual(len(value), 2)
                self.assertTrue(all(type(x) is float for x in value))
        assert_aggregate(data)

    def test_frame_alignment_prior_and_receipt_fail_closed(self):
        records, rows, prior = self.records, self.rows, self.prior
        last = records[-1]
        for other in (replace(last, person=6), replace(last, development=True),
                      replace(last, seconds=last.seconds+1), replace(last, digest=records[0].digest),
                      replace(last, path=records[0].path), replace(last, annotation="unexpected")):
            with self.assertRaises(ValueError):
                analysis.report(records[:-1]+(other,), rows, prior)
        for bad in (self.remaining(1), dict(rows, extra=rows[last.digest]),
                    dict(rows, **{last.digest: rows[records[0].digest]})):
            with self.assertRaises(ValueError):
                analysis.report(records, bad, prior)
        moved = prior.difference([records[0].digest]).union([records[30].digest])
        with self.assertRaisesRegex(ValueError, "prior|pairs"):
            analysis.report(records, rows, moved)
        for group, field, value in (("key", "lock", "changed"), ("summary", "readySeconds", 0),
                                    ("timing", "markerDifferences", 1), ("metrics", "events", 1),
                                    ("key", "method", {"methodSha256": "different"})):
            bad = deepcopy(rows[last.digest])
            bad[group][field] = value
            with self.assertRaises(ValueError):
                analysis.report(records, dict(rows, **{last.digest: bad}), prior)


if __name__ == "__main__":
    unittest.main()
