"""Generated controls and one explicit private, offline replay gate."""
from copy import deepcopy
from hashlib import sha256
import inspect
import json
import os
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import sleep_context_budget as study

RECEIPT = study.mix.ROOT/"docs/SLEEP-CONTEXT-BUDGET-RESULTS.json"
SHA = "46b84f64b3c403e8c46eab61c4a268af85acbf06adacd7f7ecab5be692e38442"


def scores(n, order=()):
    out = np.zeros((n, 5))
    out[:, 0] = n+1
    out[list(order), 0] = np.arange(1, len(order)+1)
    return out


def score(frozen, wrong=()):
    labels = np.array([int(i in wrong) for i in frozen.grid])
    return study.count(frozen, labels, np.zeros_like(labels))


def cluster():
    # A first isolated request consumes half the budget. Packing can admit
    # the next four consecutive foci instead. No disagreement is assumed.
    return study.queues(tuple(range(60)), 60, scores(60, [2, 25, 26, 27, 28, 29]))


class ContextTests(unittest.TestCase):
    def test_published_aggregate_links_to_the_original_queues(self):
        source, _, parent, method = study.references()
        raw = RECEIPT.read_bytes()
        self.assertEqual(sha256(raw).hexdigest(), SHA)
        r = json.loads(raw)
        self.assertEqual(study.encode(r), raw)
        text = (study.mix.ROOT/"web/lib/sleep-context-budget-evidence.mjs").read_bytes()
        self.assertEqual(text.split(b"export const contextBudgetText = `", 1)[1], raw + b"`;\n")
        self.assertEqual((r["protocol"], r["codeSha256"], r["planSha256"]),
                         (study.PROTOCOL, method, study.PINS[study.PLAN]))
        self.assertEqual((r["parentProtocol"], r["parentAggregateSha256"]),
                         (parent["protocol"], study.PARENT_SHA))
        for field in ("index", "features", "license", "doi", "attribution", "people",
                      "nights", "trailingSeconds", "audit"):
            self.assertEqual(r[field], parent[field])
        self.assertEqual(r["features"], source["sourceFeatures"])
        self.assertEqual(r["bootstrap"], dict(draws=10000, seed=822, unit="participant"))
        self.assertEqual(r["enumeratedCases"], 8192)
        counts, policies = r["counts"], r["policies"]
        self.assertEqual(set(policies), set(study.POLICIES))
        self.assertEqual(counts["budget"], parent["total"]["margin"]["selected"])
        self.assertEqual(counts["epochs"], parent["total"]["epochs"])
        self.assertEqual(counts["errors"], parent["total"]["errors"])
        self.assertEqual(counts["errors"], counts["supportedErrors"]+counts["unsupportedErrors"])
        self.assertEqual(counts["priorUnsupported"]+policies["expanded"]["selected"], counts["budget"])
        self.assertEqual(counts["priorUnsupportedErrors"]+policies["expanded"]["found"],
                         parent["total"]["margin"]["found"])
        self.assertEqual(policies["packed"]["selected"], policies["matched"]["selected"])
        for name, cell in policies.items():
            self.assertEqual(cell["displayed"], cell["selected"]+cell["context"])
            self.assertEqual(cell["displaySeconds"], 30*cell["displayed"])
            self.assertEqual(counts["budget"], cell["displayed"]+cell["unused"]-cell["excess"])
            self.assertEqual(cell["found"]+cell["missedSupported"], counts["supportedErrors"])
            self.assertEqual(cell["missedUnsupported"], counts["unsupportedErrors"])
            self.assertEqual(cell["coverage"], cell["found"]/counts["errors"])
            self.assertEqual(cell["yield"], cell["found"]/cell["selected"])
            self.assertEqual(r["means"][name]["yieldDefined"]+r["means"][name]["yieldUndefined"], r["people"])
            if name in ("rank", "packed"):
                self.assertEqual(cell["nightsOver"], 0)
        self.assertAlmostEqual(sum(r["decomposition"].values()), r["primary"]["differencePoints"])
        self.assertAlmostEqual(100*(r["means"]["packed"]["coverage"]-r["means"]["rank"]["coverage"]),
                               r["primary"]["differencePoints"])
        self.assertNotRegex(raw.decode(), r"ST7[0-9]{2}[12]J|SC4[0-9]{2}[12][A-Z]|\.edf|\.npz|/home/|/tmp/")

    @unittest.skipUnless(os.environ.get("CEREBRO_SLEEP_CACHE"), "optional private Sleep-EDF replay")
    def test_private_replay(self):
        root = Path(os.environ["CEREBRO_SLEEP_CACHE"])
        self.assertTrue(root.is_absolute() and root.is_dir() and root.resolve(strict=True) == root
                        and not root.is_relative_to(study.mix.ROOT))
        self.assertTrue(all(not (root/name).is_symlink() for name in ("cassette", "telemetry")))
        actual = study.encode(study.run(root/"cassette", root/"telemetry"))
        study.budget_check()
        self.assertEqual(sha256(actual).hexdigest(), SHA)
        self.assertEqual(actual, RECEIPT.read_bytes())

    def test_pinned_parent_and_loader(self):
        source, prior, parent, method = study.references()
        self.assertEqual(method, sha256(Path(study.__file__).read_bytes()).hexdigest())
        self.assertEqual(sha256(study.encode(parent)).hexdigest(), study.PARENT_SHA)
        self.assertEqual(parent["features"], source["sourceFeatures"])
        self.assertEqual(parent["epochs"], prior["epochs"])
        for pins, name in [(study.PINS, study.PLAN), (study.PINS, study.PARENT),
                           (study.old.PINS, "scripts/sleep_stage_mix.py"),
                           (study.mix.PINS, "scripts/sleep_telemetry.py")]:
            with patch.dict(pins, {name: "0"*64}), self.assertRaises(ValueError):
                study.references()
        with patch.object(study, "PARENT_SHA", "0"*64), self.assertRaises(ValueError):
            study.references()

    def test_enumerates_every_short_recording_and_cap(self):
        self.assertEqual(study.generated_controls(), sum((1 << n)*(n+1)*2 for n in range(1, 9)))
        # At equal summed priority the count wins first, then cost, then earliest tuple.
        self.assertEqual(study.pack(18, [2, 6, 10, 11, 15], 4), (10, 11))
        self.assertEqual(study.pack(12, [8, 2, 4, 9], 5), (8, 9))
        self.assertEqual(study.pack(9, [2, 6, 7, 3], 4), (2, 3))
        study.check_endpoints(8, {2: 2, 3: 1}, 4, 3, 2, 4)
        with self.assertRaisesRegex(ValueError, "Independent optimum"):
            study.check_endpoints(8, {2: 2, 3: 1}, 4, 2, 1, 3)

    def test_only_retained_neighbors_are_available(self):
        grid = tuple(i for i in range(31) if i != 10)
        recovered = study.positions((np.array(grid)+.5)/31, 31)
        self.assertEqual(grid, recovered)
        q = study.queues(grid, 31, scores(30, [9, 10, 5]))
        self.assertFalse(q.support & {0, 9, 10, 11, 30})
        self.assertEqual(q.prior, {5, 9, 11})
        record = score(q, [4, 9, 11])
        self.assertEqual(record["priorUnsupported"], 2)
        self.assertEqual(record["priorUnsupportedErrors"], 2)
        for name, choice in zip(study.POLICIES, q.choices, strict=True):
            self.assertEqual(choice.foci, {5})
            self.assertEqual(choice.shown, {4, 5, 6})
            cell = record["policies"][name]
            self.assertEqual((cell["found"], cell["missedSupported"], cell["missedUnsupported"]), (0, 1, 2))
        with self.assertRaisesRegex(ValueError, "gap"):
            study.measure([9], {9: 1}, set(grid))

    def test_adjacency_merges_episodes_without_merging_nights(self):
        self.assertEqual(study.measure([2, 5], {2: 2, 5: 1}, set(range(8))).episodes, 1)
        self.assertEqual(study.measure([2, 6], {2: 2, 6: 1}, set(range(8))).episodes, 2)
        first = study.queues(tuple(range(30)), 30, scores(30, [29, 28]))
        second = study.queues(tuple(range(30)), 30, scores(30, [0, 1]))
        self.assertEqual(first.choices[0].foci, {28})
        self.assertEqual(second.choices[0].foci, {1})
        self.assertEqual(study.summarize([[score(first, [29]), score(second, [0])]]*22)
                         ["policies"]["packed"]["episodes"], 44)

    def test_grid_and_input_validation(self):
        for row in ([.15, .15], [.15, .05], [.05, .1500001], [.15, 1], [-.05], [np.nan], []):
            with self.assertRaises(ValueError):
                study.positions(np.array(row), 10)
        for grid in ((0, 0), (0, 3), (1, 0), (0, 1.0), (True, 2)):
            with self.assertRaises(ValueError):
                study.queues(grid, 3, scores(2))
        for bad in (np.full((3, 5), np.nan), np.ones((3, 4)), scores(3).astype(int)):
            with self.assertRaises(ValueError):
                study.queues((0, 1, 2), 3, bad)
        with self.assertRaises(ValueError):
            study.count(cluster(), np.full(60, 5), np.zeros(60, dtype=int))
        for ranked, cap in (([0, 1], 2), ([1, 1], 1), ([1], -1), ([1], 6)):
            with self.assertRaises(ValueError):
                study.pack(5, ranked, cap)

    def test_hidden_labels_cannot_change_a_queue(self):
        self.assertEqual(tuple(inspect.signature(study.select).parameters),
                         ("grid", "length", "scores_a", "scores_b"))
        self.assertEqual(tuple(inspect.signature(study.queues).parameters), ("grid", "length", "scores"))
        q = cluster()
        before, after = score(q), score(q, range(60))
        self.assertEqual(q, cluster())
        for name in study.POLICIES:
            a, b = before["policies"][name], after["policies"][name]
            self.assertEqual(a["found"], 0)
            self.assertEqual(b["found"], b["selected"])
            for k in ("selected", "displayed", "episodes", "excess", "context"):
                self.assertEqual(a[k], b[k])
        with self.assertRaises(AttributeError):
            q.choices[0].foci.add(1)

    def test_solvers_must_agree_on_selection_and_objective(self):
        a = scores(40)
        b = a.copy()
        b[1, 0] += 1e-10
        with self.assertRaisesRegex(ValueError, "Different solver queues"):
            study.select(tuple(range(40)), 40, a, b)
        a = scores(40, [1, 2, 3, 4])
        b = a.copy()
        b[0, 0] = 1e-10
        b[0, 1] = 2e-10
        a[0, 0] = 3e-10
        with self.assertRaisesRegex(ValueError, "Score disagreement"):
            study.select(tuple(range(40)), 40, a, b)

    def test_comparators_and_exact_workload(self):
        q = cluster()
        rank, packed, matched, expanded = q.choices
        self.assertEqual(rank.foci, {2, 25})
        self.assertEqual(packed.foci, {25, 26, 27, 28})
        self.assertGreater(packed.weight, rank.weight)
        self.assertEqual(matched.foci, {2, 25, 26, 27})
        self.assertEqual(expanded.foci, {2, 25, 26, 27, 28, 29})
        items = score(q, [2, 28])["policies"]
        for name, displayed, episodes, captured in [("rank", 6, 2, 1), ("packed", 6, 1, 1),
                                                    ("matched", 8, 2, 1), ("expanded", 10, 2, 2)]:
            cell = items[name]
            self.assertEqual((cell["displayed"], cell["episodes"], cell["found"]),
                             (displayed, episodes, captured))
            self.assertEqual(cell["excess"], displayed-6)
            self.assertEqual(cell["displaySeconds"], 30*displayed)
            self.assertEqual(cell["nightsOver"], int(displayed > 6))

    def test_paired_coverage_denominators_and_seeded_interval(self):
        q = cluster()
        pairs = [[score(q, [26]), score(q)]]*10 + [[score(q, [2]), score(q, [10])]]*11
        missing = study.queues(tuple(range(0, 60, 2)), 60, scores(30))
        report = study.summarize(pairs+[[score(missing, [0]), score(missing)]])
        self.assertEqual(report["counts"]["nightsWithoutErrors"], 11)
        self.assertEqual(report["counts"]["nightsWithoutSupport"], 2)
        self.assertAlmostEqual(report["policies"]["packed"]["coverage"], 10/33)
        self.assertAlmostEqual(report["means"]["packed"]["coverage"], 10/22)
        self.assertAlmostEqual(report["means"]["rank"]["coverage"], 5.5/22)
        self.assertAlmostEqual(report["means"]["packed"]["yield"], 10/(21*8))
        self.assertEqual(report["means"]["packed"]["yieldUndefined"], 1)
        self.assertEqual(report["means"]["packed"]["yieldDefined"], 21)
        primary = report["primary"]
        self.assertEqual([primary[k] for k in ("improved", "worsened", "tied")], [10, 11, 1])
        self.assertAlmostEqual(primary["differencePoints"], 100*(10-5.5)/22)
        self.assertAlmostEqual(sum(report["decomposition"].values()), primary["differencePoints"])
        draws = np.random.default_rng(822).integers(0, 22, size=(10000, 22), dtype=np.int64)
        points = ((draws < 10).sum(1) - .5*((draws >= 10) & (draws < 21)).sum(1))*100/22
        np.testing.assert_allclose(primary["intervalPoints"], np.percentile(points, [2.5, 97.5]),
                                   rtol=0, atol=1e-12)
        self.assertEqual(json.loads(study.encode(report)), report)

    def test_empty_denominators_and_integrity(self):
        for q in [study.queues(tuple(range(29)), 29, scores(29)),
                  study.queues(tuple(range(0, 60, 2)), 60, scores(30))]:
            cases = [[score(q, [1, 2]), score(q)]]*22
            r = study.summarize(cases)
            for name in ("rank", "packed", "matched"):
                self.assertIsNone(r["policies"][name]["yield"])
                self.assertIsNone(r["means"][name]["yield"])
                self.assertEqual(r["means"][name]["yieldUndefined"], 22)
                self.assertEqual(r["means"][name]["coverage"], 0)
            with self.assertRaisesRegex(ValueError, "Undefined participant coverage"):
                study.summarize(cases[:-1]+[[score(q), score(q)]])
            with self.assertRaises(ValueError):
                study.summarize(cases[:-1])
            for field in ("selected", "context", "displaySeconds", "missedUnsupported", "unused"):
                corrupted = deepcopy(cases)
                corrupted[0][0]["policies"]["packed"][field] += 1
                with self.assertRaises(ValueError):
                    study.summarize(corrupted)

    def test_memory_drift_and_offline_gates(self):
        with patch("resource.getrusage", return_value=SimpleNamespace(ru_maxrss=study.LIMIT_KIB+1)):
            with self.assertRaisesRegex(ValueError, "Peak memory"):
                study.budget_check()
        pins = study.references()
        with patch.object(study, "environment"), patch.object(study, "budget_check"), \
                patch.object(study, "references", side_effect=[pins, (*pins[:3], "changed")]), \
                patch.object(study, "generated_controls", return_value=0), \
                patch.object(study, "replay", return_value={}):
            with self.assertRaisesRegex(ValueError, "definition changed"):
                study.run(None, None)
        for event in ("socket.connect", "socket.getaddrinfo", "subprocess.Popen"):
            with self.assertRaises(PermissionError):
                study.offline(event, ())


if __name__ == "__main__":
    unittest.main()
