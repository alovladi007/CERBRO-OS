"""Independent scalar examples and guardrails for paired EEG/fMRI contrasts."""
from copy import deepcopy
from hashlib import md5, sha256
from itertools import combinations, permutations
import json
from math import fsum
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import connectome_contrasts as study
import contrast_statistics as s


def exact(group, slope, counts=None, *, swap=False):
    """Actually substitute other people, evaluate each prediction and enumerate copies."""
    if counts is None:
        counts = [1]*len(group)
    ids = [i for i, count in enumerate(counts) for _ in range(count)]
    rows = []
    for i, j in combinations(ids, 2):
        if i == j:
            continue
        x, y = group[i]-group[j]
        residual = (y-slope*x)**2
        if swap:
            reference = (y+slope*x)**2
        else:
            other = [k for k in ids if k not in (i, j)]
            reference = np.mean([(y-slope*(group[k, 0]-group[l, 0]))**2
                                 for k, l in permutations(other, 2)], axis=0)
        rows.append([residual.mean(), np.mean(y**2), reference.mean()])
    return np.mean(rows, axis=0)


def literal(groups, counts):
    """Fit and score at the edge level using repeated copies, without moment matrices."""
    folds = []
    for group, visits in zip(groups, counts, strict=True):
        ids = [i for i, n in enumerate(visits) for _ in range(n)]
        folds.append([group[i]-group[j] for i, j in combinations(ids, 2) if i != j])
    coefficients, errors = [], []
    for held, rows in enumerate(folds):
        train = [pair for index, pair in enumerate(folds) if index != held]
        xy = fsum(fsum(a*b for x, y in site for a, b in zip(x, y))/(len(site)*len(site[0][0]))
                  for site in train)
        xx = fsum(fsum(a**2 for x, y in site for a in x)/(len(site)*len(site[0][0]))
                  for site in train)
        slope = xy/xx
        coefficients.append(slope)
        errors.append(np.mean([[np.mean((y-slope*x)**2), np.mean(y**2),
                                np.mean(y**2)+np.mean((slope*x)**2)] for x, y in rows], axis=0))
    return coefficients, np.mean(errors, axis=0)


def fixture():
    rng = np.random.default_rng(921)
    sizes = {"a": [1]*4, "b": [2, 3, 3, 3, 2, 3], "c": [1]*5, "d": [1]*4}
    scans = rng.normal(size=(sum(map(sum, sizes.values())), 2, 15))
    scans[:, 1] += 0.6*scans[:, 0]
    counts = s.multiplicities([len(v) for v in sizes.values()], draws=47)
    return sizes, scans, counts


def groups_and_repeats(sizes, scans):
    groups, repeated = [], []
    offset = 0
    for name, sessions in sizes.items():
        people = []
        for count in sessions:
            obs = scans[offset:offset+count]
            offset += count
            people.append(obs.mean(axis=0))
            if name == "b":
                repeated.append(obs)
        groups.append(np.stack(people))
    return groups, repeated


class Statistics(unittest.TestCase):
    def setUp(self):
        self.sizes, self.scans, self.counts = fixture()
        adjusted = s.project(self.scans, 6)
        self.groups, self.repeated = groups_and_repeats(self.sizes, adjusted)

    def analysis(self, scans=None):
        return s.analyze(self.scans if scans is None else scans, 6, self.sizes, "b", self.counts,
                         primary=True, permutations=53)

    def test_projection_ignores_endpoint_and_class_offsets_each_session(self):
        rng = np.random.default_rng(91)
        shifted = self.scans.copy()
        for row in shifted:
            for modality in row:
                effects = rng.normal(size=6)
                classes = rng.normal(size=4)
                for k, (i, j) in enumerate(combinations(range(6), 2)):
                    kind = 0 if j < 3 else 1 if i >= 3 else 2 if j-i == 3 else 3
                    modality[k] += effects[i]+effects[j]+classes[kind]
        adjusted = s.project(self.scans, 6)
        np.testing.assert_allclose(s.project(shifted, 6), adjusted, atol=1e-12)
        np.testing.assert_allclose(s.project(adjusted, 6), adjusted, atol=1e-12)
        independent = np.concatenate([s.project(r[None], 6) for r in self.scans])
        np.testing.assert_allclose(independent, adjusted, atol=1e-12)
        with self.assertRaises(ValueError):
            s.project(self.scans, 5)

    def test_held_out_contrasts_and_disjoint_controls_exhaustively(self):
        result = self.analysis()
        adjusted = result["adjusted"]
        unit = [np.ones(len(g), dtype=int) for g in self.groups]
        slopes, pooled = literal(self.groups, unit)
        for name, beta, group in zip(self.sizes, slopes, self.groups):
            row = adjusted["centers"][name]
            self.assertAlmostEqual(beta, row["slope"], places=13)
            np.testing.assert_allclose(exact(group, beta),
                                       [row["mse"], row["zeroMse"], row["mismatchMse"]], atol=1e-12)
        self.assertAlmostEqual(1-pooled[0]/pooled[1], adjusted["pooled"]["gain"])
        self.assertAlmostEqual(1-pooled[0]/pooled[2], adjusted["pooled"]["gainVsMismatch"])
        within = np.mean([exact(person, slopes[1], swap=True) for person in self.repeated], axis=0)
        row = result["withinPerson"]
        np.testing.assert_allclose(within, [row["mse"], row["zeroMse"], row["swapMse"]], atol=1e-12)

    def test_original_kernel_against_primal_regression_and_fold_differencing(self):
        for held, target in enumerate(self.groups):
            train = np.concatenate([g for k, g in enumerate(self.groups) if k != held])
            x, y = train[:, 0], train[:, 1]
            z = (x-x.mean(axis=0))/x.std(axis=0)
            design = np.vstack((z, np.eye(x.shape[1])*np.sqrt(x.shape[1])))
            rhs = np.vstack((y-y.mean(axis=0), np.zeros((x.shape[1], y.shape[1]))))
            beta = np.linalg.lstsq(design, rhs, rcond=None)[0]
            predicted = ((target[:, 0]-x.mean(axis=0))/x.std(axis=0)) @ beta+y.mean(axis=0)
            error = predicted-target[:, 1]
            expected = 2*np.var(error, ddof=1, axis=0).mean()
            self.assertAlmostEqual(expected, s.kernel_mse(self.groups, held), places=12)

    def test_corrupt_held_targets_never_changes_held_slope(self):
        moments = np.stack([s.pair_terms(group).mean(axis=0) for group in self.groups])
        beta = s.slopes(moments)
        for held in range(4):
            changed = moments.copy()
            changed[held, 1:] *= 10**14
            new = s.slopes(changed)
            self.assertEqual(beta[held], new[held])
            self.assertNotEqual(beta[(held+1)%4], new[(held+1)%4])

    def test_shared_center_effects_cancel_and_adverse_site_is_retained(self):
        rng = np.random.default_rng(682)
        maps = []
        for i, group in enumerate(self.groups):
            x = group[:, 0]
            y = (2 if i != 2 else -2)*x + rng.normal(size=x.shape[1])*100
            maps.append(np.stack([x, y], axis=1))
        point = s.between(maps, self.sizes)[0]["centers"]["c"]
        self.assertAlmostEqual(point["slope"], 2.0)
        self.assertAlmostEqual(point["gain"], -3.0)
        for site in maps:
            site += rng.normal(size=site.shape[1:])*100
        self.assertAlmostEqual(s.between(maps, self.sizes)[0]["centers"]["c"]["gain"], -3.0)

    def test_bootstrap_full_refit_against_participant_copy_loops(self):
        report = self.analysis()
        between, within = [], []
        for visits in zip(*self.counts):
            slopes, scores = literal(self.groups, visits)
            between.append([1-scores[0]/scores[1], 1-scores[0]/scores[2]])
            copies = [exact(g, slopes[1], swap=True) for g, n in zip(self.repeated, visits[1])
                      for _ in range(n)]
            same = np.mean(copies, axis=0)
            within.append([1-same[0]/same[1], 1-same[0]/same[2]])
        for values, summary, key in ((between, report["adjusted"]["pooled"], "gainVsMismatch95"),
                                     (within, report["withinPerson"], "gainVsSwap95")):
            expected = np.quantile(values, [.025, .975], axis=0)
            np.testing.assert_allclose(expected.T, [summary["gain95"], summary[key]], atol=1e-12)
        for block in self.counts:
            self.assertTrue(np.all(np.count_nonzero(block, axis=1) > 1))

    def test_permutation_refits_stratify_and_rescore_all_folds(self):
        report = self.analysis()["adjusted"]
        rng = np.random.Generator(np.random.PCG64(3905114))
        assignments = []
        for visits in self.sizes.values():
            order = np.tile(np.arange(len(visits)), (53, 1))
            for k in sorted(set(visits)):
                ids = [i for i, v in enumerate(visits) if v == k]
                for draw in order:
                    draw[ids] = rng.permutation(ids)
            assignments.append(order)
        gains = []
        for sources in zip(*assignments):
            permuted = []
            for group, p, visits in zip(self.groups, sources, self.sizes.values()):
                np.testing.assert_array_equal(np.asarray(visits)[p], visits)
                permuted.append(np.stack((group[p, 0], group[:, 1]), axis=1))
            _, scores = literal(permuted, [np.ones(len(g), dtype=int) for g in permuted])
            gains.append(1-scores[0]/scores[1])
        test = report["identityCheck"]
        np.testing.assert_allclose(np.quantile(gains, [.025, .975]), test["gain95"], atol=1e-12)
        count = sum(g >= report["pooled"]["gain"]-1e-12 for g in gains)
        self.assertEqual(count, test["extreme"])
        self.assertEqual((count+1)/54, test["tail"])

    def test_first_session_control_ignores_all_additional_scans(self):
        before = self.analysis()
        altered = self.scans.copy()
        offset = 0
        for sessions in self.sizes.values():
            for k in sessions:
                altered[offset+1:offset+k, 0] *= -12
                offset += k
        after = self.analysis(altered)
        self.assertEqual(before["firstSession"], after["firstSession"])
        self.assertNotEqual(before["adjusted"]["pooled"], after["adjusted"]["pooled"])

    def test_degeneracy_and_invalid_sampling_fail_closed(self):
        with self.assertRaises(ValueError):
            s.weighted_terms(s.pair_terms(self.groups[0]), np.array([[4, 0, 0, 0]]))
        with self.assertRaises(ValueError):
            s.between([self.groups[0][:3], self.groups[1]], ["a", "b"])
        with self.assertRaises(ValueError):
            s.slopes(np.zeros((4, 3)))
        with self.assertRaises(ValueError):
            s.gains(np.array([1, 1, 0]))
        with self.assertRaises(ValueError):
            s.assignments(np.random.default_rng(1), [2, 3, 3, 0], 10)
        bad = self.scans.copy()
        bad[0, 1, 0] = np.nan
        with self.assertRaises(ValueError):
            self.analysis(bad)
        with self.assertRaises(ValueError):
            self.analysis(self.scans[1:])


class Verification(unittest.TestCase):
    def test_frozen_inputs_and_denominators(self):
        self.assertEqual(len(study.pins()), 3)
        sizes = {s: [2]*3+[3]*23 if s == study.REPEAT else [1]*n for s, n in study.SITES.items()}
        self.assertEqual(study.coverage(sizes)["totals"],
                         dict(people=72, sessions=121, personPairs=691, sessionPairs=72))
        with patch.object(study, "LOCK_SHA", "f"*64), self.assertRaises(ValueError):
            study.pins()
        with patch.object(study, "PLAN_SHA", "e"*64), self.assertRaises(ValueError):
            study.pins()

    def test_archive_size_checksum_and_symlink_guards(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)/"fixture.zip"
            with ZipFile(path, "w") as archive:
                archive.writestr("fixture", b"test data")
            raw = path.read_bytes()
            pin = dict(bytes=len(raw), md5=md5(raw, usedforsecurity=False).hexdigest(),
                       sha256=sha256(raw).hexdigest())
            with study.archive(path, pin) as bundle:
                self.assertEqual(bundle.read("fixture"), b"test data")
            for field in pin:
                with self.assertRaises(ValueError), study.archive(path, {**pin, field: 0}):
                    self.fail("Accepted corrupt pin")
            link = path.with_name("unsafe.zip")
            link.symlink_to(path)
            with self.assertRaises(ValueError), study.archive(link, pin):
                self.fail("Accepted symlink")

    def test_homolog_order_and_bad_vectors(self):
        study.check_labels(["l1", "l2", "r1", "r2"], "l", "r", 4)
        for names in (["l1", "l2", "r2", "r1"], ["l1", "l1", "r1", "r1"]):
            with self.assertRaises(ValueError):
                study.check_labels(names, "l", "r", 4)
        data = {"fMRI": np.arange(6.), "EEG": [
            {"name": m, "bands": [{"name": b, "conn": np.arange(6.)+i}
                                    for i, b in enumerate(study.BANDS)]}
            for m in study.METHODS]}
        seen = set()
        x, y = study.measurements(data, 6, seen)
        np.testing.assert_array_equal(x, y+2)
        with self.assertRaises(ValueError):
            study.measurements(data, 6, seen)
        damaged = deepcopy(data)
        damaged["EEG"][-1]["bands"][0]["conn"][4] = np.nan
        with self.assertRaises(ValueError):
            study.measurements(damaged, 6, set())
        damaged = deepcopy(data)
        damaged["EEG"][0]["bands"][2]["name"] = "changed"
        with self.assertRaises(ValueError):
            study.measurements(damaged, 6, set())

    def test_inconsistent_atlas_session_identity_stops_export(self):
        keys = [("site", "anonymous", ("sessionA", "sessionB"))]
        altered = [("site", "anonymous", ("sessionB", "sessionA"))]
        with tempfile.TemporaryDirectory() as folder, patch.object(study, "validate_labels"), \
             patch.object(study, "read_atlas", side_effect=[(keys, {}, None), (altered, {}, None)]), \
             patch.object(s, "analyze") as compute, self.assertRaisesRegex(ValueError, "identities"):
            study.run(Path(folder))
        compute.assert_called_once()

    def test_reports_are_strict_json(self):
        example = {"test": [1, 0.5]}
        self.assertEqual(json.loads(study.encode(example)), example)
        js = study.encode(example, module=True)
        self.assertEqual(json.loads(js.split("export const CONNECTOME_CONTRASTS = ")[1][:-1]), example)
        with self.assertRaises(ValueError):
            study.encode({"test": float("nan")})


MODULE = ROOT/"web/lib/connectome-contrasts-evidence.mjs"


def published():
    source = MODULE.read_text(encoding="utf-8")
    report = json.loads(source.split("export const CONNECTOME_CONTRASTS = ", 1)[1].strip()[:-1])
    if source != study.encode(report, module=True)+"\n":
        raise ValueError("Module must contain only the generated evidence")
    return report


class Published(unittest.TestCase):
    def test_provenance_and_coverage(self):
        data = published()
        self.assertEqual(data["protocolCommit"], study.PROTOCOL)
        self.assertEqual(data["protocolSha256"], study.PLAN_SHA)
        self.assertEqual(data["manifestSha256"], study.LOCK_SHA)
        self.assertEqual(data["files"], study.pins())
        self.assertEqual(data["codeSha256"],
                         {name: study.digest(ROOT/"scripts"/name) for name in study.SOURCE})
        self.assertEqual(data["primary"], "desikan/adjusted/pooled/gain")
        self.assertEqual((data["bootstrap"]["draws"], data["bootstrap"]["seed"]), (10000, 3905113))
        sizes = {s: [2]*3+[3]*23 if s == study.REPEAT else [1]*n for s, n in study.SITES.items()}
        self.assertEqual(data["coverage"], study.coverage(sizes))
        self.assertEqual(set(data["results"]), {"desikan", "destrieux"})
        self.assertLess(MODULE.stat().st_size, 30000)

    def test_published_pooled_errors_ratios_and_conditional_bounds(self):
        def compare(row, other):
            self.assertAlmostEqual(row["gain"], 1-row["mse"]/row["zeroMse"], places=13)
            self.assertAlmostEqual(row["gainVs"+other],
                                   1-row["mse"]/row[other.lower()+"Mse"], places=13)
            if other == "Mismatch":
                self.assertGreaterEqual(row["mismatchMse"], row["zeroMse"])
            if "kernelMse" in row:
                self.assertAlmostEqual(row["kernelGain"], 1-row["kernelMse"]/row["zeroMse"], places=13)

        for name, result in published()["results"].items():
            n = study.ATLASES[name]
            self.assertEqual((result["regions"], result["edges"]), (n, n*(n-1)//2))
            for mode in ("adjusted", "raw", "firstSession"):
                site_results = result[mode]["centers"]
                self.assertEqual(list(site_results), list(study.SITES))
                overall = result[mode]["pooled"]
                for row in [*site_results.values(), overall]:
                    compare(row, "Mismatch")
                for key in ("mse", "zeroMse", "mismatchMse", "kernelMse"):
                    if key != "kernelMse" or mode == "adjusted":
                        self.assertAlmostEqual(overall[key], fsum(r[key] for r in
                                               site_results.values())/4, places=13)
            repeated = result["withinPerson"]
            compare(repeated, "Swap")
            for row, other in ((result["adjusted"]["pooled"], "Mismatch"), (repeated, "Swap")):
                for key in ("gain95", "gainVs"+other+"95"):
                    low, high = row[key]
                    self.assertLess(low, 0)
                    self.assertGreater(high, 0)
            self.assertEqual(result["adjusted"]["centers"][study.REPEAT]["slope"],
                             result["firstSession"]["centers"][study.REPEAT]["slope"])
            self.assertLess(result["adjusted"]["pooled"]["gain"], 0)
            self.assertLess(result["adjusted"]["pooled"]["kernelGain"], 0)

    def test_published_permutations_and_privacy(self):
        data = published()
        primary = data["results"]["desikan"]["adjusted"]
        check = primary["identityCheck"]
        self.assertEqual((check["seed"], check["draws"], check["extreme"]), (3905114, 19999, 11583))
        self.assertEqual(check["tail"], (check["extreme"]+1)/(check["draws"]+1))
        self.assertAlmostEqual(primary["pooled"]["gain"], -0.00003272742674265139, places=14)
        self.assertNotIn("identityCheck", data["results"]["destrieux"]["adjusted"])

        def inspect(record):
            for key, value in record.items():
                if isinstance(value, dict):
                    inspect(value)
                elif isinstance(value, list):
                    self.assertIn(key, {"gain95", "gainVsSwap95", "gainVsMismatch95"})
                    self.assertEqual(len(value), 2)
                    self.assertTrue(all(isinstance(v, float) and np.isfinite(v) for v in value))
                else:
                    self.assertIsInstance(value, (float, int))
                    self.assertTrue(np.isfinite(value))
        inspect(data["results"])

    def test_article_tables_agree_with_full_precision_aggregates(self):
        def number(value, digits=9):
            return f"{value:.{digits}f}".replace("-", "−")

        def percent(value):
            return f"{value:+.6%}".replace("-", "−")

        article = (ROOT/"docs/CONNECTOME-CONTRASTS-RESULTS.md").read_text(encoding="utf-8")
        results = published()["results"]
        for row in results["desikan"]["adjusted"]["centers"].values():
            values = [number(row["slope"], 6), number(row["mse"]), number(row["zeroMse"]),
                      percent(row["gain"])]
            self.assertIn(" | ".join(values), article)
        for atlas in results.values():
            main = atlas["adjusted"]["pooled"]
            within = atlas["withinPerson"]
            for row in (main, within):
                self.assertIn(percent(row["gain"]), article)
                for counts in row["gain95"]:
                    self.assertIn(percent(counts), article)
            for row, key, gain in ((main, "kernelMse", "kernelGain"),
                                    (atlas["raw"]["pooled"], "mse", "gain"),
                                    (atlas["firstSession"]["pooled"], "mse", "gain")):
                values = [number(row[key]), number(row["zeroMse"]), percent(row[gain])]
                self.assertIn(" | ".join(values), article)
            for row, other in ((main, "Mismatch"), (within, "Swap")):
                self.assertIn(number(row[other.lower()+"Mse"]), article)
                self.assertIn(percent(row["gainVs"+other]), article)
                for bound in row["gainVs"+other+"95"]:
                    self.assertIn(percent(bound), article)

    @unittest.skipUnless(os.environ.get("CEREBRO_CONTRAST_CACHE"), "requires approved private archives")
    def test_exact_release_replay(self):
        replay = study.run(Path(os.environ["CEREBRO_CONTRAST_CACHE"]))
        self.assertEqual(study.encode(replay, module=True)+"\n", MODULE.read_text(encoding="utf-8"))
