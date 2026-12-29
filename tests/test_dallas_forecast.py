"""Dallas reader, participant split, forward estimates, resampling, bounds and optional exact replay."""
from hashlib import sha256
from io import BytesIO
from itertools import product
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import dallas_forecast as f
import dallas_source as s
import dallas_tables as t
import numpy as np

RESULT = ROOT/"docs"/"DALLAS-FORECAST-RESULTS.json"


def workbook(rows, labels=("Wave", "HasData", t.RECALL, "S#"), suffix="", rel=""):
    file = BytesIO()
    with ZipFile(file, "w") as z:
        z.writestr("xl/workbook.xml", '<workbook xmlns="w" '
                   'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                   '<sheets><sheet name="Episodic Memory-W2" r:id="sheet"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels", '<rels><rel Id="sheet" '+rel+
                   ' Target="worksheets/sheet9.xml"/></rels>')
        z.writestr("xl/sharedStrings.xml", '<sst xmlns="w">'+''.join(
            f"<si><t>{k}</t></si>" for k in labels)+'</sst>')
        content = "".join(f'<c r="{chr(65+j)}1" t="s"><v>{j}</v></c>' for j in range(len(labels)))
        parts = ['<sheet xmlns="w"><row r="1">'+content+'</row>']
        for n, row in enumerate(rows, start=2):
            parts.append(f'<row r="{n}">')
            for j, v in enumerate(row):
                parts.append(f'<c r="{chr(65+j)}{n}"><v>{v}</v></c>')
            parts.append(suffix+'</row>')
        z.writestr("xl/worksheets/sheet9.xml", "".join(parts)+'</sheet>')
    return file.getvalue()


class Inputs(unittest.TestCase):
    def test_redirect_confined_to_the_snapshot_object(self):
        url = s.S3+s.PRIOR_FILE+"?versionId=v"
        self.assertEqual(s.validate_location(url), url)
        for bad in (url.replace("https:", "http:"), url.replace("s3.", "cdn."), url+"#frag",
                    url+"&x=secret", url.replace("cognition/", "../"), url+"&versionId=w"):
            with self.assertRaises(ValueError):
                s.validate_location(bad)

    def test_blob_identity_and_atomic_private_immutability(self):
        data = {"sha": s.PRIOR, "truncated": False, "tree": [
            {"path": name, "sha": s.PINS[k][1], "size": s.PINS[k][0]} for name, k in (
                ("dataset_description.json", s.DESCRIPTION), ("participants.json", "participants.json"),
                (s.ROSTER, s.ROSTER))]}
        s.check_tree(json.dumps(data))
        data["tree"][-1]["sha"] = "0"*40
        with self.assertRaises(ValueError):
            s.check_tree(json.dumps(data))
        with self.assertRaises(ValueError):
            s.storage(ROOT)
        raw = b"verified"
        with TemporaryDirectory() as folder, patch.dict(s.PINS, {"sample": (8, sha256(raw).hexdigest())}):
            root = s.storage(Path(folder))
            with patch.object(s, "get", return_value=raw) as fetch:
                s.acquire_one(root, "sample")
                s.acquire_one(root, "sample")
                self.assertEqual(fetch.call_count, 1)
                saved = root/"sample"
                self.assertEqual(s.read(root, "sample"), raw)
                saved.write_bytes(b"modified")
                with self.assertRaises(ValueError):
                    s.acquire_one(root, "sample")
                self.assertEqual(saved.read_bytes(), b"modified")
                saved.unlink()
                saved.symlink_to(root/"absent")
                with self.assertRaises(OSError):
                    s.acquire_one(root, "sample")
                self.assertEqual(fetch.call_count, 1)
            root.chmod(0o755)
            with self.assertRaises(ValueError):
                s.storage(root)

    def test_identifier_linkage_and_split_before_filtering(self):
        keys = [str(i) for i in range(1, 18)]
        ordered = sorted(keys, key=lambda j: sha256(f"cerebro-dallas-forward-v1|{j}".encode()).hexdigest())
        self.assertEqual(t.split(keys[::-1]), (tuple(ordered[:10]), tuple(ordered[10:])))
        h = "\t".join(t.ROSTER_FIELDS)+"\n"
        r = "\t41\t45\t4\t4\tn/a\t9\n"
        self.assertEqual(t.roster((h+"sub-00019"+r).encode())[0], ((), ("19",)))
        with self.assertRaisesRegex(ValueError, "duplicate"):
            t.roster((h+"sub-00019"+r+"19.0"+r).encode())
        for failure in ("sub-0001.7", "1e2", "-1", "unknown", ""):
            with self.assertRaises(ValueError):
                t.identifier(failure)

    def test_projection_by_heading_and_wave_ignores_unrequested_cells(self):
        raw = workbook([[2, 1, 0, "002.0"], [2, 2, "xx", 3]])
        tables, names = t.project(raw, {"2", "4"}, True, (2,))
        self.assertEqual(tables["Episodic Memory", 2]["2"], ("1", "0"))
        self.assertEqual(names["Episodic Memory-W2"]["unmatchedRoster"], 1)
        self.assertEqual(names["Episodic Memory-W2"]["unmatchedWorkbook"], 1)
        t.project(workbook([[2, 1, 0, 5]], suffix='<c r="E2"><f>unused</f></c>'), {"5"}, True, (2,))

    def test_ambiguous_or_active_measurements_stop(self):
        row = [2, 1, 1, 5]
        for raw in (workbook([row, row]), workbook([[3, 1, 1, 5]]),
                    workbook([row], ("Wave", "HasData", "Other", "S#")),
                    workbook([row], ("Wave", "HasData", t.RECALL, "S#", "HopDelayRcll15_W2")),
                    workbook([row], rel='TargetMode="External"'), workbook([[2, 1, "0</v><f>1+2</f><v>3", 5]])):
            with self.assertRaises(ValueError):
                t.project(raw, {"5"}, True, (2,))

    def test_values_flags_and_baseline_limit(self):
        for row, reason in [(None, "uncertain"), (("1", "NA"), "unavailable"), (("1", ""), "unavailable"),
                            (("1", "xx"), "conflict"), (("2", "0"), "conflict"), (("2", "xx"), "nonreturn"),
                            (("", "xx"), "nonreturn"), (("", "4"), "uncertain"), (("1", "NaN"), "invalid"),
                            (("1", "13"), "invalid"), (("1", "3.5"), "invalid"), (("1", "-1"), "invalid")]:
            self.assertEqual(f.measure(row, "C"), (reason, None))
        self.assertEqual(f.measure(("1", "0"), "C"), ("usable", 0))
        self.assertEqual(f.measure(("1", "12.0"), "C"), ("usable", 12))
        self.assertEqual(f.measure(("1", "2500001"), "BASE")[0], "invalid")
        self.assertEqual(f.measure(("1", "3000", "4000"), "H", 1400000), ("usable", 5))
        self.assertEqual(f.measure(("1", "3000", "4000"), "H")[0], "missingBaseline")
        self.assertEqual(f.measure(("1", "3000", "4000"), "H", 6000)[0], "invalid")
        self.assertEqual(f.measure(("1", "NA", "4000"), "H", 1400000)[0], "unavailable")
        self.assertEqual(f.measure(("1", "3000", "100000"), "H", 1400000)[0], "invalid")


def fixture(n=50):
    rng = np.random.default_rng(264)
    a = rng.uniform(23, 80, n)
    return np.column_stack((a, a+5, rng.integers(0, 13, (n, 2)), rng.uniform(3, 7, (n, 2)),
                            rng.uniform(2, 6, (n, 2))))


def reference(d, e, y):
    """Per-resample literal masked least squares check, no shared production predictor calls."""
    i, j = ((2, 4), (4, 2))[y]
    rate = (d[:, i+1]-d[:, i])/d[:, y+6]
    last = e[:, i+1]
    out = [last, last+4.5*(last-e[:, i])/e[:, 6+y], last+4.5*rate.mean()]
    for columns in ([0, i], [0, i, j]):
        x, z = d[:, columns], e[:, np.asarray(columns)+1]
        scale = x.std(axis=0)
        scale[scale == 0] = 1.
        mat = np.vstack(((x-x.mean(axis=0))/scale, np.sqrt(10)*np.eye(len(columns))))
        slope = np.linalg.lstsq(mat, np.r_[rate-rate.mean(), np.zeros(len(columns))], rcond=None)[0]
        out.append(last+4.5*(rate.mean()+(z-x.mean(axis=0))/scale@slope))
    return np.clip(np.column_stack(out), 0, (12, 1000)[y])


class Forward(unittest.TestCase):
    def test_issue_history_excludes_missing_early_intervals_and_ignores_late_visits(self):
        ids = tuple("abcd")
        roster = {k: dict(zip(t.ROSTER_FIELDS[1:5], ["60", "64", "4", "5"])) for k in ids}
        roster["b"]["MRIW1toW2"] = "n/a"
        roster["d"]["AgeCog_W2"] = "111"
        first = {k: (("usable", 9), ("usable", 5)) for k in ids}
        second = dict(first, c=(("unavailable", None), ("usable", 5)))
        keep, features, flow = f.history(ids, roster, first, second)
        self.assertEqual(keep, ("a",))
        self.assertEqual((flow["ageOrInterval"], flow["incompleteMeasures"]), (2, 1))
        roster["a"].update({"CogW2toW3": "xx", "MRIW2toW3": "1", "AgeCog_W3": "105"})
        np.testing.assert_array_equal(features, f.history(ids, roster, first, second)[1])
        self.assertEqual(features.tolist(), [[60, 64, 9, 9, 5, 5, 4, 5]])

    def test_closed_form_estimators_clipping_and_personal_intervals(self):
        dev = np.tile([42, 46, 5, 7, 6, 5, 4, 2], (40, 1)).astype(float)
        ev = np.array([[51, 54, 8, 4, 1, 2, 2, 3], [65, 70, 1, 11, 7, 5, 5, 4]], float)
        for y, expected in enumerate(([[4, 0, 6.25, 6.25, 6.25], [11, 12, 12, 12, 12]],
                                      [[2, 3.5, 0, 0, 0], [5, 2.75, 2.75, 2.75, 2.75]])):
            pred = f.forecast(dev, ev, y)
            np.testing.assert_allclose(pred, expected)
            self.assertLess(f.verify_point(dev, ev, y, pred), 1e-10)
            pred[0, 0] += 1
            with self.assertRaises(ValueError):
                f.verify_point(dev, ev, y, pred)

    def test_paired_refitted_intervals_against_independent_individual_draws(self):
        train, test = fixture(42), fixture(64)[42:]
        target = np.arange(len(test)) % 9
        for y in (0, 1):
            np.testing.assert_allclose(f.forecast(train, test, y), reference(train, test, y), atol=1e-12)
            draws = []
            rng = np.random.Generator(np.random.PCG64(4856001+y))
            for _ in range(41):
                d = rng.integers(len(train), size=len(train))
                e = rng.integers(len(test), size=len(test))
                errors = abs(reference(train[d], test[e], y)-target[e, None]).mean(axis=0)
                draws.append([*errors, *(errors[1:]-errors[0]), errors[4]-errors[3]])
            expected = np.percentile(draws, [2.5, 97.5], axis=0).T
            for batch in (1, 17, 64):
                np.testing.assert_allclose(f.intervals(train, test, target, y, 41, batch), expected, atol=1e-12)

    def test_all_missing_target_pairs_attain_bounds(self):
        pred = np.array([[1, 7], [4, 9], [11, 0]], float)
        possible = [np.diff(-np.abs(pred-np.array([6, *ys])[:, None]).mean(axis=0))[0]
                    for ys in product(range(13), repeat=2)]
        np.testing.assert_allclose(f.bounds(pred, np.array([6, np.nan, np.nan]), 0, 1),
                                   [min(possible), max(possible)])
        self.assertEqual(f.bounds(pred, np.ones(3), 1, 1), [0., 0.])

    def test_small_evaluation_group_blocks_and_suppresses_means(self):
        ids = range(30)
        third = {i: (("usable", 8),) if i < 24 else (("nonreturn", None),) for i in ids}
        roster = {i: {"CogW2toW3": "4.5"} for i in ids}
        report = f.summarize(fixture(40), fixture(30), ids, None, 0, third, roster)
        self.assertIsNone(report["wave2Means"])
        self.assertEqual(report["status"], "blocked-insufficient-outcomes")


class Frozen(unittest.TestCase):
    def test_report_hashes_and_denominators(self):
        report = json.loads(RESULT.read_bytes())
        self.assertEqual(report["originalCheck"]["linkedForecasts"], "blocked")
        self.assertEqual(sum(report["originalCheck"]["matchingHeaders"].values()), 0)
        for directory, entries in (("docs", {k: v["sha256"] for k, v in report["protocols"].items()}),
                                   ("scripts", report["codeSha256"])):
            for path, digest in entries.items():
                self.assertEqual(sha256((ROOT/directory/path).read_bytes()).hexdigest(), digest)
        objects = report["source"]["verifiedObjects"]
        self.assertEqual(set(objects), set(s.PINS))
        for key, (size, digest) in s.PINS.items():
            self.assertEqual(objects[key]["bytes"], size)
            if len(digest) == 64:
                self.assertEqual(objects[key]["sha256"], digest)
        for name in ("development", "evaluation"):
            a = report["allocation"][name]
            self.assertEqual(a["ageOrInterval"]+a["eligible"]+a["incompleteMeasures"], a["assigned"])
        self.assertEqual(sum(report["allocation"][n]["assigned"] for n in ("development", "evaluation")), 464)
        for item, n in (("wave1", 464), ("wave2", 464), ("wave3", 464), ("evaluationEligibleW3", 108),
                        ("developmentEligibleW3", 154)):
            item = report["coverage"][item]
            for key in ("C", "H"):
                self.assertEqual(sum(item[key].values()), n)
                self.assertLessEqual(item["bothUsable"], item[key]["usable"])
            self.assertGreaterEqual(item["bothUsable"], item["C"]["usable"]+item["H"]["usable"]-n)
        for key in ("C", "H"):
            out = report["outcomes"][key]
            self.assertEqual(out["issued"], out["observed"]+out["missing"])
            self.assertEqual(out["observed"], report["coverage"]["evaluationEligibleW3"][key]["usable"])
            self.assertEqual(set(out["rules"]), set(f.RULES))
            for pair in out["contrasts"]:
                delta = out["rules"][pair["left"]]["mae"]-out["rules"][pair["right"]]["mae"]
                self.assertAlmostEqual(pair["delta"], delta, places=8)
                self.assertAlmostEqual(sum(pair["fullGroupBounds"])/2, delta*out["observed"]/out["issued"], places=8)
            self.assertGreater(out["contrasts"][-1]["delta"], 0)
            self.assertLess(out["contrasts"][-1]["ci95"][0], 0)
        self.assertNotIn("sub-", RESULT.read_text())

    def test_tables_match_aggregate_including_uncertainty(self):
        report = json.loads(RESULT.read_bytes())
        article = RESULT.with_suffix(".md").read_text().replace("−", "-")
        for protocol in report["protocols"].values():
            self.assertIn(protocol["revision"], article)
        for outcome in report["outcomes"].values():
            for model in outcome["rules"].values():
                lo, hi = model["ci95"]
                self.assertIn(f"{model['mae']:.5f} [{lo:.5f}, {hi:.5f}] | {model['signedError']:+.5f}", article)
            for pair in outcome["contrasts"]:
                for value in (pair["delta"], *pair["ci95"], *pair["fullGroupBounds"]):
                    self.assertIn(f"{value:.5f}", article)

    @unittest.skipUnless(os.environ.get("CEREBRO_DALLAS_CACHE"), "optional private Dallas replay")
    def test_verified_release_replay(self):
        actual = f.run(Path(os.environ["CEREBRO_DALLAS_CACHE"]))
        self.assertEqual(f.render(actual).encode(), RESULT.read_bytes())


if __name__ == "__main__":
    unittest.main()
