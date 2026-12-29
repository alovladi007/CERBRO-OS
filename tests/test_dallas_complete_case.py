"""Generated Dallas controls. Only the opt-in method may use a private cache."""
from hashlib import sha256
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import dallas_complete_case as cc
import numpy as np


def fixture():
    """Synthetic enrollment with some targets available in only one modality."""
    f = cc.engine()
    t, s = f.tables, f.source
    ids = tuple(str(i) for i in range(1, 465))
    groups = t.split(ids)
    roster = {k: dict(zip(t.ROSTER_FIELDS[1:], [str(25+i % 50), str(29+i % 50), "4", "5",
                                                "unused-late-clock", "unused-late-interval"]))
              for i, k in enumerate(ids)}
    eligible = set(groups[0][:154]+groups[1][:108])
    test = groups[1][:108]
    data = {("GlobalVariables", 1): {k: ("1", "1400000") for k in ids}}
    for w in (1, 2, 3):
        cognitive, volumes = {}, {}
        for i, key in enumerate(ids):
            cognitive[key] = ("1", str((i*(w+1)+w) % 13))
            volumes[key] = ("1", str(3500+(i*w*13) % 510), str(3300+(i*w*19) % 500))
            if w == 2 and key not in eligible:
                cognitive[key] = ("1", "NA")
            if w == 3 and key in test:
                pos = test.index(key)
                if pos >= 74:
                    cognitive[key] = ("2", "xx")
                if pos >= 67 and pos not in (74, 75):
                    volumes[key] = ("1", "", "") if pos < 74 else ("2", "xx", "xx")
        data["Episodic Memory", w] = cognitive
        data["SubcorticalVolume", w] = volumes
    data["Episodic Memory", 3][test[0]] = ("1", "0")
    files = {s.AMENDED: b"generated-recall", s.IMAGING: b"generated-imaging", s.ROSTER: b"generated"}
    prior = {"inventory": {}, "allocation": {"roster": 464}}
    for name, n, kept in (("development", 278, 154), ("evaluation", 186, 108)):
        prior["allocation"][name] = {"assigned": n, "eligible": kept, "incompleteMeasures": n-kept,
                                      "ageOrInterval": 0}
    prior["coverage"] = {"evaluationEligibleW3": f.available(test, 3, data, f.read_wave(test, data, 3))}
    return groups, roster, files, data, prior


def build(parts):
    f = cc.engine()
    groups, roster, files, tables, prior = parts
    events = []
    original = f.forecast

    def predict(train, evaluation, y):
        events.append(("predict", y, len(evaluation)))
        return original(train, evaluation, y)

    def project(raw, ids, cognitive, waves):
        events.append(("read", waves))
        selected = {k: v for k, v in tables.items() if k[1] in waves and (k[0] == "Episodic Memory") == cognitive}
        return selected, {}

    with patch.object(f.tables, "project", side_effect=project), \
            patch.object(f.tables, "roster", return_value=(groups, roster)), \
            patch.object(f, "forecast", side_effect=predict):
        result = cc.prepare(f, files, prior)
    return result, events


def prediction(both, persistence):
    x = np.zeros((len(both), 5))
    x[:, 4], x[:, 0] = both, persistence
    return x


def generated_prior(f, pred, target):
    valid = np.isfinite(target)
    losses = np.abs(pred[valid]-target[valid, None]).mean(axis=0)
    return {"delta": float(losses[4]-losses[0]), "left": "bothMeasures", "right": "persistence",
            "fullGroupBounds": f.bounds(pred, target, 4, 0)}


def independent_pair(train, evaluation, y):
    """Rebuild rule 5 with an explicit intercept and an augmented least-squares system."""
    i, j = ((2, 4), (4, 2))[y]
    x, z = train[:, [0, i, j]], evaluation[:, [1, i+1, j+1]]
    mu = x.mean(axis=0)
    sd = x.std(axis=0)
    sd[np.ptp(x, axis=0) == 0] = 1.
    design = np.column_stack([np.ones(len(x)), (x-mu)/sd])
    penalty = np.column_stack([np.zeros(3), np.sqrt(10.)*np.eye(3)])
    rates = (train[:, i+1]-train[:, i])/train[:, 6+y]
    fitted = np.linalg.lstsq(np.vstack([design, penalty]), np.r_[rates, np.zeros(3)], rcond=None)[0]
    current = evaluation[:, i+1]
    change = fitted[0]+((z-mu)/sd)@fitted[1:]
    return np.clip(current+4.5*change, 0, (12, 1000)[y]), current


class Controls(unittest.TestCase):
    def test_issue_before_late_projection_order_coverage_and_zero(self):
        parts = fixture()
        (train, evaluation, pred, targets), events = build(parts)
        self.assertEqual(events, [("read", (1, 2))]*2+[("predict", 0, 108), ("predict", 1, 108)]
                         + [("read", (3,))]*2)
        self.assertEqual((train.shape, evaluation.shape), ((154, 8), (108, 8)))
        self.assertEqual(targets[0, 0], 0.)
        self.assertEqual(np.isfinite(targets).sum(axis=0).tolist(), [74, 69])
        self.assertEqual(np.flatnonzero(np.isfinite(targets).all(axis=1)).tolist(), list(range(67)))
        self.assertTrue(np.isnan(targets[74, 0]) and np.isfinite(targets[74, 1]))
        self.assertTrue(np.isnan(targets[68, 1]) and np.isfinite(targets[68, 0]))
        groups, roster, _, rows, _ = parts
        rows["Episodic Memory", 3][groups[1][0]] = ("1", "12")
        rows["SubcorticalVolume", 3][groups[0][0]] = ("2", "xx", "xx")
        for row in roster.values():
            row.update({"CogW2toW3": "1", "MRIW2toW3": "9"})
        (d, e, changed, later), _ = build(parts)
        self.assertEqual(later[0, 0], 12.)
        for left, right in ((train, d), (evaluation, e), *zip(pred, changed)):
            np.testing.assert_array_equal(left, right)
        rows["Episodic Memory", 3][groups[1][0]] = ("2", "xx")
        with self.assertRaises(cc.Stop):
            build(parts)

    def test_score_masks_and_nonfinite_guard(self):
        target = np.array([[0, 3], [2, 5], [3, np.nan], [np.nan, 4], [np.nan, np.nan]])
        c = prediction([1, 5, 7, 2, 4], [2, 1, 4, 1, 3])
        h = prediction([5, 2, 1, 4, 3], [3, 4, 2, 6, 4])
        np.testing.assert_allclose(cc.score((c, h), target), [[4/3, .5, -5/6], [2/3, 2, 4/3]])
        for invalid in (np.full_like(target, np.nan), np.where(np.isfinite(target), target, np.inf)):
            with self.assertRaises(cc.Stop):
                cc.score((c, h), invalid)
        unpaired = target.copy()
        unpaired[:2, 0] = np.nan
        with self.assertRaisesRegex(cc.Stop, "Empty"):
            cc.score((c, h), unpaired)
        c[-1, 4] = np.nan
        with self.assertRaises(cc.Stop):
            cc.score((c, h), target)

    def test_shared_draws_against_separate_refits_and_literal_nested_losses(self):
        f = cc.engine()
        (train, evaluation, _, targets), _ = build(fixture())
        rng = np.random.Generator(np.random.PCG64(4856003))
        independent = []
        for _ in range(37):
            d = rng.integers(154, size=154, dtype=np.int64)
            e = rng.integers(108, size=108, dtype=np.int64)
            self.assertLess(len(set(e)), len(e))
            both = np.isfinite(targets[e]).all(axis=1)
            draw = []
            for y in range(2):
                a, b = independent_pair(train[d], evaluation[e], y)
                outcome = targets[e, y]

                def effect(mask):
                    return abs(a[mask]-outcome[mask]).mean()-abs(b[mask]-outcome[mask]).mean()

                draw.append([effect(both), effect(both)-effect(np.isfinite(outcome))])
            independent.append(draw)
        expected = np.moveaxis(np.percentile(independent, [2.5, 97.5], axis=0), 0, -1)
        for batch in (1, 7, 32, 64):
            with patch.object(f, "verify_point", wraps=f.verify_point) as check:
                actual = cc.intervals(f, train, evaluation, targets, draws=37, batch=batch)
            self.assertEqual(check.call_count, 20)
            np.testing.assert_allclose(actual, expected, atol=1e-12, rtol=0)
        with patch.object(f, "verify_point", return_value=1.):
            with self.assertRaises(cc.Stop):
                cc.intervals(f, train, evaluation, targets, draws=10)

    def test_tipping_at_tie_boundary_and_possible_reversal_in_both_directions(self):
        f = cc.engine()
        target = np.array([0., np.nan, np.nan])
        for loss, width, expected in [(2, 0, "direction-preserved"), (2, 1, "direction-preserved"),
                                      (2, 2, "boundary-tie"), (2, 3, "reversal-inside-envelope"),
                                      (2, 2+1e-10, "boundary-tie"), (0, 0, "observed-tie"),
                                      (0, 3, "observed-tie")]:
            for sign in (-1, 1):
                arms = [[loss, width, 0], [0, 0, 0]]
                pred = prediction(*arms[::sign])
                comparison = generated_prior(f, pred, target)
                result = cc.tipping(f, pred, target, comparison)
                self.assertEqual(result["status"], expected)
                self.assertEqual(result["zeroWidth"], width == 0)
                self.assertEqual(result["averageAtTie"], -sign*loss/2)
                self.assertEqual(result["missingEnvelope"], [-round(width/2, 4), round(width/2, 4)])
                comparison["fullGroupBounds"][0] += 1e-5
                with self.assertRaises(cc.Stop):
                    cc.tipping(f, pred, target, comparison)
        with self.assertRaises(cc.Stop):
            cc.tipping(f, pred, np.zeros(3), {})

    def test_grid_floor_negative_values_and_shift_derived_from_published_reference(self):
        limits = np.array([[-.301, .122], [-.048, .047]])
        first = cc.disclosure(-.051, limits, -.033, 0)
        second = cc.disclosure(-.098, limits, -.033, 0)
        self.assertEqual(first, second)
        self.assertEqual(first, {"grid": .05, "commonRange": [-.10, -.05], "shiftRange": [-.10, 0.],
                                 "commonCI95": [-.35, .15], "shiftCI95": [-.05, .05]})
        h = cc.disclosure(-.05, limits, -.03, 1)
        self.assertEqual(h["commonRange"], [-.05, -.04])
        self.assertEqual(h["shiftRange"], [-.02, -.01])
        self.assertEqual(h["commonCI95"], [-.31, .13])
        with self.assertRaises(cc.Stop):
            cc.disclosure(.1, limits[:, ::-1], .05, 1)



class Integrity(unittest.TestCase):
    def test_protocol_code_and_reader_drift_stop_before_old_replay(self):
        f = cc.engine()
        self.assertEqual(cc.PLAN[0], "e3a4ed0a35194f2de595093acdf1dc7f863955a8")
        self.assertEqual(cc.SEED, 4856003)
        self.assertEqual((cc.DRAWS, cc.CHECK_REFITS), (5000, 10))
        self.assertEqual(cc.code_hashes(), {name: sha256((ROOT/name).read_bytes()).hexdigest()
                                           for name in cc.NEW_CODE})
        with patch.object(f, "run", side_effect=AssertionError("Must never open a data source")):
            for name in cc.READERS:
                with patch.dict(cc.READERS, {name: "0"*64}), self.assertRaisesRegex(cc.Stop, "changed"):
                    cc.run(None)
            with patch.object(cc, "PLAN", (cc.PLAN[0], "0"*64)), self.assertRaises(cc.Stop):
                cc.run(None)

    def test_original_gate_exact_bytes_before_any_new_projections(self):
        f = cc.engine()
        generated = {"software": cc.SOFTWARE, "codeSha256": cc.READERS, "illustration": "generated"}
        raw = f.render(generated).encode()
        with patch.object(cc.platform, "python_version", return_value="3.12.16"), \
                patch.object(cc.np, "__version__", "2.2.6"), \
                patch.object(cc, "pinned", return_value=raw), \
                patch.object(f, "run", return_value=generated) as replay, \
                patch.object(cc, "source_bytes") as later:
            self.assertEqual(cc.original_gate(f, None), generated)
            replay.return_value = dict(generated, illustration="different")
            with self.assertRaisesRegex(cc.Stop, "did not reproduce"):
                cc.run(None)
            later.assert_not_called()

    def test_changed_source_length_or_digest_and_failure_heading_stop(self):
        f = cc.engine()
        s = f.source
        files = {k: ("generated-"+k).encode() for k in s.PINS}
        failure = {"linkedForecasts": "blocked"}
        details = {k: {"bytes": len(v), "sha256": sha256(v).hexdigest()} for k, v in files.items()}
        prior = {"source": {"verifiedObjects": details}, "originalCheck": failure}
        meta = {k: {"Units": "years"} for k in f.tables.ROSTER_FIELDS[1:]}
        with patch.object(s, "storage", return_value=None), patch.object(s, "metadata", return_value=meta), \
                patch.object(s, "prior_metadata"), patch.object(s, "read", side_effect=lambda root, k: files[k]), \
                patch.object(f.tables, "failed_original", return_value=failure) as checked:
            self.assertEqual(cc.source_bytes(f, None, prior), files)
            with patch.dict(files, {s.AMENDED: b"x"*len(files[s.AMENDED])}), self.assertRaises(cc.Stop):
                cc.source_bytes(f, None, prior)
            with patch.dict(files, {s.IMAGING: b"truncated"}), self.assertRaises(cc.Stop):
                cc.source_bytes(f, None, prior)
            checked.return_value = {"linkedForecasts": "changed"}
            with self.assertRaises(cc.Stop):
                cc.source_bytes(f, None, prior)

    def test_generated_aggregate_omits_unrounded_estimates_and_residual_cells(self):
        f = cc.engine()
        parts = fixture()
        arrays, _ = build(parts)
        train, evaluation, pred, targets = arrays
        prior = {"outcomes": {}, "design": {"units": {"C": "words", "H": "normalized"}},
                 "protocols": {}, "source": {"study": "Generated", "citation": "fixture", "license": "test",
                                             "original": {}, "correction": {}}}
        for y, name in enumerate(cc.ENDPOINTS):
            observed = int(np.isfinite(targets[:, y]).sum())
            prior["outcomes"][name] = {"issued": 108, "observed": observed, "missing": 108-observed,
                                       "contrasts": [generated_prior(f, pred[y], targets[:, y])]}
        short = cc.intervals(f, train, evaluation, targets, draws=29)
        with patch.object(cc, "original_gate", return_value=prior), \
                patch.object(cc, "source_bytes", return_value={i: b"generated" for i in range(9)}), \
                patch.object(cc, "prepare", return_value=arrays), patch.object(cc, "intervals", return_value=short):
            report = json.loads(cc.render(cc.run(None)))
            self.assertEqual((report["issued"], report["common"]), (108, 67))
            self.assertEqual(report["schema"], "cerebro.dallas-complete-case.v1")
            self.assertEqual(set(report), {"issued", "common", "schema", "protocol", "baseline", "software",
                                           "codeSha256", "source", "design", "outcomes", "precision", "limits"})
            raw = cc.score(pred, targets)
            for y, name in enumerate(cc.ENDPOINTS):
                row = report["outcomes"][name]
                self.assertEqual(set(row), {"unit", "observed", "missing", "publishedDifference",
                                            "publishedBounds", "commonRange", "shiftRange", "grid",
                                            "commonCI95", "shiftCI95", "tipping"})
                self.assertEqual(set(row["tipping"]), {"status", "averageAtTie", "missingEnvelope", "zeroWidth"})
                self.assertEqual(row["missing"], (34, 39)[y])
                self.assertAlmostEqual(row["commonRange"][1]-row["commonRange"][0], row["grid"])
                for j, key in enumerate(("common", "shift")):
                    low, high = row[key+"Range"]
                    self.assertLessEqual(low, raw[y, j+1])
                    self.assertGreaterEqual(high, raw[y, j+1])
                    start, end = row[key+"CI95"]
                    self.assertLessEqual(start, short[y, j, 0])
                    self.assertGreaterEqual(end, short[y, j, 1])
                    for v in (low, high, start, end):
                        self.assertAlmostEqual(v/row["grid"], round(v/row["grid"]))
                missing = ~np.isfinite(targets[:, y])
                d = np.abs(pred[y][:, 4]-targets[:, y])-np.abs(pred[y][:, 0]-targets[:, y])
                self.assertEqual(row["tipping"]["averageAtTie"], round(-np.nansum(d)/missing.sum(), 4))
            prior["outcomes"]["C"]["contrasts"][0]["delta"] += 1.e-6
            with self.assertRaises(cc.Stop):
                cc.run(None)

    def test_cli_does_not_echo_private_inputs_on_failure(self):
        with patch.object(sys, "argv", ["sensitivity", "PRIVATE_TEST_PATH"]), \
                patch.object(cc, "run", side_effect=OSError("PRIVATE_TEST_PATH")), \
                self.assertRaises(SystemExit) as failure:
            cc.main()
        self.assertNotIn("PRIVATE_TEST_PATH", str(failure.exception))


class Replay(unittest.TestCase):
    @unittest.skipUnless(os.environ.get("CEREBRO_DALLAS_CACHE"), "optional private Dallas sensitivity replay")
    def test_verified_release_replay(self):
        actual = cc.render(cc.run(Path(os.environ["CEREBRO_DALLAS_CACHE"]))).encode("utf-8")
        self.assertTrue(actual == cc.ARTIFACT.read_bytes(), "Dallas sensitivity aggregate did not reproduce")


if __name__ == "__main__":
    unittest.main()
