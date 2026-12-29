"""Generated exact panel enumerations and optional authorized donor replay."""
from contextlib import nullcontext, redirect_stdout
from hashlib import sha256
from io import StringIO
from itertools import combinations, product
import json
import math
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[key] = "1"

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import state_donors as audit

AGGREGATE = ROOT/"docs/STATE-DONORS-RESULTS.json"
DIGEST = "5dfa6ec210b46e1594a81be1f0af9c13a657f70c39d73a633240ccfb2592d8b2"


def small_groups():
    rng = np.random.default_rng(918)
    return {key: tuple(rng.normal(loc=0.1*j, size=((2+i % 2) if key == audit.LOCAL else 1, 3))
                       for i in range(count))
            for j, (key, count) in enumerate(zip(audit.GROUPS, (3, 8, 4, 5), strict=True))}


def generated_release():
    """No image archive. Generated vectors have the exact release dimensions and session counts."""
    rng = np.random.default_rng(709)
    scans = rng.normal(size=(121, 2, 2278))
    keys, sizes = [], {}
    for group, count in audit.GROUPS.items():
        sizes[group] = lengths = [2]*3+[3]*23 if group == audit.LOCAL else [1]*count
        for i, n in enumerate(lengths):
            labels = (None,) if n == 1 else tuple("dummy-"+str(j) for j in reversed(range(n)))
            keys.append((group, "generated-"+str(i), labels))
    return keys, sizes, scans


def average(rows):
    return math.fsum(rows) / len(rows)


def literal(groups, *, reverse=False, omit=None):
    """Six donors. Enumerate panels directly with no variance or inclusion formula."""
    budget = 6
    people = [x[::-1].tolist() if reverse else x.tolist() for x in groups[audit.LOCAL]]
    external = [[person[0].tolist() for person in donors]
                for group, donors in groups.items() if group not in (audit.LOCAL, omit)]
    outside = list(product(*(combinations(block, budget//len(external)) for block in external)))
    sums = {key: [] for key in ("history", "recent", "localOnly", "localCombined", "externalOnly", "externalCombined")}
    terms = {k: [] for k in sums if k not in ("history", "recent")}
    for i, visits in enumerate(people):
        h, target = visits[:-1], visits[-1]
        history = [average(column) for column in zip(*h)]

        def loss(values):
            return average([(x-y)**2 for x, y in zip(values, target)])

        sums["history"].append(loss(history))
        sums["recent"].append(loss(h[-1]))
        others = [x[0] for j, x in enumerate(people) if j != i]
        for policy, panels in (("local", combinations(others, budget)),
                               ("external", (sum(blocks, ()) for blocks in outside))):
            predictions = []
            for panel in panels:
                p = [average(column) for column in zip(*panel)]
                combined = [average(column) for column in zip(*(h+[p]))]
                predictions.append((p, combined))
            for key, vectors in zip((policy+"Only", policy+"Combined"), zip(*predictions)):
                sums[key].append(average([loss(v) for v in vectors]))
                terms[key].append(loss([average(col) for col in zip(*vectors)]))
    mse = {k: average(v) for k, v in sums.items()}
    estimated = {k: average(v) for k, v in terms.items()}
    h, local, outside = mse["history"], mse["localCombined"], mse["externalCombined"]
    stats = [(outside-local)/h, outside-local, 1-local/h, 1-outside/h]
    return mse, estimated, stats


def prior_numbers(groups):
    """All local peers, by direct means for each target."""
    answers = {}
    for key in ("release", "reverse"):
        people = [x if key == "release" else x[::-1] for x in groups[audit.LOCAL]]
        rows = []
        for i, person in enumerate(people):
            peers = np.mean([x[0] for j, x in enumerate(people) if i != j], axis=0)
            h, target = person[:-1], person[-1]
            models = [np.mean(h, axis=0), h[-1], peers, (h.sum(axis=0)+peers)/len(person)]
            rows.append([float(np.mean(np.square(model-target))) for model in models])
        answers[key] = dict(zip(("history", "recent", "peers", "combined"), map(average, zip(*rows)), strict=True))
    return answers


class DonorTests(unittest.TestCase):
    def test_five_scenarios_against_every_possible_panel(self):
        groups = small_groups()
        for reverse, omitted in ((False, None), (True, None), *((False, s) for s in audit.OUTSIDE)):
            with self.subTest(reverse=reverse, omitted=omitted):
                checks = {}
                row = audit.scenario(groups, reverse=reverse, omit=omitted, budget=6, checks=checks)
                expected, mean_only, stats = literal(groups, reverse=reverse, omit=omitted)
                self.assertEqual(set(row["mse"]), set(expected))
                self.assertEqual(sum(row["externalDraws"].values()), 6)
                self.assertEqual(row["localAvailable"], 7)
                self.assertNotIn(omitted, row["externalAvailable"])
                for name, mse in expected.items():
                    self.assertAlmostEqual(row["mse"][name], mse, places=12)
                for name, loss in mean_only.items():
                    self.assertAlmostEqual(row["terms"][name]["meanPrediction"], loss, places=12)
                    self.assertAlmostEqual(row["terms"][name]["sampling"], expected[name]-loss, places=12)
                np.testing.assert_allclose([row["estimates"][k] for k in audit.METRICS], stats, atol=1e-12, rtol=0)
                self.assertLess(max(checks.values()), 1e-12)

    def test_all_deletions_and_intervals_by_literal_refitting(self):
        groups = small_groups()
        deleted = audit.deletions(groups, budget=6)
        variances = [0.]*4
        for key, members in groups.items():
            series = []
            for j in range(len(members)):
                reduced = {**groups, key: tuple(x for i, x in enumerate(members) if i != j)}
                series.append(literal(reduced)[-1])
            np.testing.assert_allclose(deleted[key], series, atol=1e-12, rtol=0)
            for j, column in enumerate(zip(*series)):
                mu = average(column)
                variances[j] += (len(column)-1)*average([(value-mu)**2 for value in column])
        point = dict(zip(audit.METRICS, literal(groups)[-1]))
        info = audit.intervals(point, deleted)
        self.assertEqual(info["deletions"], 20)
        for key, v in zip(audit.METRICS, variances):
            self.assertGreater(v, 0.)
            item = info["statistics"][key]
            self.assertFalse(item["degenerate"])
            self.assertAlmostEqual(item["se"], math.sqrt(v), places=12)
            margin = 1.959963984540054*math.sqrt(v)
            np.testing.assert_allclose(item["conditional95"], [point[key]-margin, point[key]+margin],
                                       atol=1e-12, rtol=0)

    def test_no_held_scan_leaks_and_local_self_exclusion(self):
        groups = small_groups()
        for reverse in (False, True):
            histories, external, held = audit.partition(groups, reverse)
            before = audit.predictions(histories, external, 6)
            changed = {k: tuple(x.copy() for x in v) for k, v in groups.items()}
            for person in changed[audit.LOCAL]:
                person[0 if reverse else -1] += 1e6
            after_h, donors, target = audit.partition(changed, reverse)
            self.assertTrue(np.all(held != target))
            after = audit.predictions(after_h, donors, 6)
            for key in before:
                for x, y in zip(before[key], after[key]):
                    np.testing.assert_array_equal(x, y)
            for i, h in enumerate(histories):
                edits = list(histories)
                edits[i] = h+1e8
                modified = audit.predictions(edits, external, 6)
                for attr in ("mean", "variance"):
                    self.assertTrue(np.array_equal(getattr(modified["localOnly"], attr)[i],
                                                   getattr(before["localOnly"], attr)[i]))
                self.assertFalse(np.array_equal(modified["localCombined"].mean[i], before["localCombined"].mean[i]))
                self.assertTrue(np.array_equal(before["externalOnly"].mean, modified["externalOnly"].mean))

    def test_exact_census_zero_variance_and_degenerate_intervals(self):
        donors = np.arange(12., dtype=np.float64).reshape(4, 3)
        center, variance = audit.panel((donors,), 4)
        np.testing.assert_array_equal(center, donors.mean(axis=0))
        self.assertEqual(variance, 0.)
        self.assertEqual(audit.panel((np.ones((4, 2)),), 2)[1], 0.)
        point = {k: .3 for k in audit.METRICS}
        rows = {k: np.full((n, 4), .3) for k, n in audit.GROUPS.items()}
        result = audit.intervals(point, rows)
        self.assertEqual(result["favoredReference"], "degenerate")
        for item in result["statistics"].values():
            self.assertEqual(item, dict(degenerate=True, se=0., conditional95=[.3, .3]))
        rows[audit.LOCAL][0, 0] = .35
        for p, expected in ((0., "uncertain"), (.4, "local"), (-.4, "external")):
            result = audit.intervals(dict(point, penalty=p), rows)
            self.assertEqual(result["favoredReference"], expected)

    def test_zero_individual_loss_is_allowed_and_zero_mean_is_blocked(self):
        groups = small_groups()
        for person in groups[audit.LOCAL]:
            person[-1] = person[:-1].mean(axis=0)
        with self.assertRaisesRegex(audit.Blocked, "mean losses"):
            audit.scenario(groups, budget=6)
        groups[audit.LOCAL][0][-1] += 1
        point = audit.scenario(groups, budget=6)
        self.assertAlmostEqual(point["mse"]["history"], 1/8)
        self.assertLess(point["estimates"]["externalGain"], 0.)
        with self.assertRaisesRegex(audit.Blocked, "mean losses"):
            audit.deletions(groups, budget=6)

    def test_invalid_samples_and_independent_check_failures(self):
        groups = small_groups()
        for blocks, m in (((), 2), ((np.ones((1, 3)),), 1), ((np.ones((2, 3)),), 3),
                          ((np.full((3, 3), np.nan),), 1), ((np.ones((3, 3)),)*2, 3),
                          ((np.ones((2, 3)),), 0)):
            with self.assertRaises(audit.Blocked):
                audit.panel(blocks, m)
        with self.assertRaises(audit.Blocked):
            audit.scenario(groups, reverse=True, omit=audit.OUTSIDE[0], budget=6)
        with self.assertRaises(audit.Blocked):
            audit.scenario(groups, omit=audit.LOCAL, budget=6)
        with self.assertRaises(audit.Blocked):
            audit.scenario(groups, budget=12)
        broken = audit.scenario(groups, budget=6)
        broken["mse"]["externalCombined"] += .001
        with self.assertRaisesRegex(audit.Blocked, "inclusionMse"):
            audit.verify_inclusions(groups, False, None, 6, broken, {})
        with self.assertRaisesRegex(audit.Blocked, "publishedMse"):
            audit.earlier_mse(groups[audit.LOCAL], {})

    def test_all_release_dimensions_with_generated_vectors_and_paired_omissions(self):
        generated = generated_release()
        groups = audit.split_release(*generated)
        # Replace only the input boundary, the old numerical targets and runtime gates.
        # An unrelated real study would fail the eight published-value checks.
        with patch.object(audit.reader, "read_atlas", return_value=generated) as read, \
                patch.object(audit.reader, "private", side_effect=lambda path: path), \
                patch.object(audit.reader, "archive", return_value=nullcontext()) as second_hash, \
                patch.object(audit, "PUBLISHED", prior_numbers(groups)), patch.object(audit, "memory"), \
                patch.object(audit, "versions", return_value={}):
            out = audit.run(Path("generated-test-standin"))
        read.assert_called_once_with(Path("generated-test-standin"), "desikan", audit.PIN)
        second_hash.assert_called_once_with(Path("generated-test-standin")/audit.ZIP, audit.PIN)
        self.assertEqual(out["jackknife"]["byGroup"], audit.GROUPS)
        self.assertEqual(out["jackknife"]["deletions"], 72)
        self.assertEqual(out["checks"]["inclusionScenarios"], 5)
        self.assertLess(max(out["checks"]["maxErrors"].values()), 1e-10)
        rows = [out["primary"], *out["sensitivity"]]
        self.assertEqual([x["omitted"] for x in rows], [None, None, *audit.OUTSIDE])
        self.assertEqual([x["order"] for x in rows], ["release", "reverse", "release", "release", "release"])
        for i, row in enumerate(rows):
            self.assertEqual(row["localAvailable"], 25)
            self.assertEqual(row["localDraw"], 12)
            self.assertEqual(sum(row["externalDraws"].values()), 12)
            self.assertEqual(set(row["externalDraws"].values()), {4 if i < 2 else 6})
            self.assertNotIn(row["omitted"], row["externalAvailable"])
            values = row["estimates"]
            self.assertAlmostEqual(values["localGain"]-values["externalGain"], values["penalty"])
            self.assertNotIn("jackknife", row)
            if i > 1:
                for key in ("history", "recent", "localOnly", "localCombined"):
                    self.assertEqual(row["mse"][key], rows[0]["mse"][key])
        self.assertNotEqual(rows[0]["mse"]["history"], rows[1]["mse"]["history"])
        text = json.dumps(out, allow_nan=False)
        self.assertNotIn("generated-", text)
        self.assertNotIn("dummy-", text)
        self.assertNotIn("targetsByPerson", text)
        self.assertEqual(json.loads(text), out)

    def test_release_rejects_repeated_keys_and_lost_coverage(self):
        keys, sizes, scans = generated_release()
        for invalid in (keys[:-1], [keys[0], keys[0], *keys[2:]],
                        [*keys[:16], (audit.LOCAL, "test", ("same", " same ")), *keys[17:]],
                        [*keys[:16], (audit.LOCAL, "test", ("first", None)), *keys[17:]]):
            with self.assertRaises(audit.Blocked):
                audit.split_release(invalid, sizes, scans)
        sizes[audit.LOCAL][-1] = 2
        with self.assertRaises(audit.Blocked):
            audit.split_release(keys, sizes, scans)
        with self.assertRaises(audit.Blocked):
            audit.split_release(keys, sizes, scans[:-1])
        # Exercise the actual upstream duplicate check on a generated connectome.
        vector = np.arange(12., dtype=float)
        seen = {sha256(vector.tobytes()).digest()}
        with self.assertRaisesRegex(ValueError, "Repeated fMRI"):
            audit.reader.measurements({"fMRI": vector}, len(vector), seen)

    def test_published_sources_and_precise_old_comparators(self):
        methods = audit.commitments()
        self.assertEqual(methods["scripts/state_donors.py"], sha256(audit.HERE.read_bytes()).hexdigest())
        self.assertEqual(audit.PROTOCOL, "9fb137241e43e2561395218cfc3aab05aa356986")

        def published(name, prefix):
            text = (ROOT/"web/lib"/name).read_text(encoding="utf-8")
            return json.JSONDecoder().raw_decode(text.split("export const "+prefix+" = ", 1)[1])[0]

        contrast = published("connectome-contrasts-evidence.mjs", "CONNECTOME_CONTRASTS")
        self.assertEqual(contrast["manifestSha256"], methods[audit.LOCK])
        self.assertEqual(contrast["files"][audit.ZIP], audit.PIN)
        self.assertEqual(len(contrast["codeSha256"]), 7)
        for name, digest in contrast["codeSha256"].items():
            self.assertEqual(methods["scripts/"+name], digest)
        prior = published("state-replay.mjs", "STATE_REPLAY")
        self.assertEqual(prior["runnerSha256"], methods["scripts/state_replay.py"])
        self.assertEqual(prior["protocolSha256"], methods["docs/STATE-REPLAY-PLAN.md"])
        for earlier, current in (("forward", "release"), ("reverse", "reverse")):
            self.assertEqual(audit.PUBLISHED[current], prior["results"]["desikan"]["fmri"][earlier]["mse"])

    def test_closed_failure_paths_for_pin_runtime_memory_and_changed_source(self):
        with patch.dict(audit.PINS, {audit.PLAN: "0"*64}), self.assertRaisesRegex(audit.Blocked, "protocol"):
            audit.commitments()
        with patch.dict(os.environ, {"OMP_NUM_THREADS": "2"}), self.assertRaisesRegex(audit.Blocked, "environment"):
            audit.versions()
        with patch.object(audit.resource, "getrusage") as usage, self.assertRaisesRegex(audit.Blocked, "memory"):
            usage.return_value.ru_maxrss = 260*1024
            audit.memory()
        for cause in ("source", "method"):
            with patch.object(audit.reader, "read_atlas", return_value=()), \
                    patch.object(audit.reader, "private", side_effect=lambda path: path), \
                    patch.object(audit, "split_release", return_value={}), \
                    patch.object(audit, "commitments", side_effect=[{"prior": 1}, {"prior": 2}]), \
                    patch.object(audit, "memory"), patch.object(audit, "versions", return_value={}), \
                    patch.object(audit, "analyze", return_value={}), \
                    patch.object(audit.reader, "archive", return_value=nullcontext()) as recheck, \
                    redirect_stdout(StringIO()) as output, self.assertRaises(SystemExit) as failed:
                if cause == "source":
                    recheck.side_effect = OSError("/sensitive/location")
                audit.main(["test-private-standin"])
            self.assertEqual(output.getvalue(), "")
            self.assertNotIn("sensitive", str(failed.exception))
            self.assertNotIn("standin", str(failed.exception))
            self.assertIn("blocked", str(failed.exception))
            if cause == "method":
                self.assertIn("runtime changed", str(failed.exception))

    def test_published_receipt_and_prior_losses(self):
        raw = AGGREGATE.read_bytes()
        self.assertEqual(sha256(raw).hexdigest(), DIGEST)
        report = json.loads(raw)
        self.assertEqual(report["methodSha256"], audit.commitments())
        self.assertEqual(report["protocolCommit"], audit.PROTOCOL)
        self.assertEqual(report["checks"]["earlierMse"], audit.PUBLISHED)
        self.assertEqual(report["jackknife"]["favoredReference"], "uncertain")
        for row in (report["primary"], *report["sensitivity"]):
            self.assertEqual(audit.contrasts(row["mse"]), row["estimates"])
            audit.verify_previous(row, audit.PUBLISHED, {})
            for key, terms in row["terms"].items():
                self.assertEqual(terms["meanPrediction"] + terms["sampling"], row["mse"][key])

    @unittest.skipUnless(os.environ.get("STATE_REPLAY_DIR"), "optional private donor replay")
    def test_private_donor_replay(self):
        report = audit.run(Path(os.environ["STATE_REPLAY_DIR"]))
        raw = (json.dumps(report, allow_nan=False, sort_keys=True, indent=2)+"\n").encode()
        self.assertEqual(sha256(raw).hexdigest(), DIGEST)
        self.assertEqual(sha256(AGGREGATE.read_bytes()).hexdigest(), DIGEST)


if __name__ == "__main__":
    unittest.main()
