"""Reproduce the public comparison and test failure cases and exact arithmetic."""
from copy import deepcopy
from fractions import Fraction
from itertools import product
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import sleep_transfer_mix as study


class SleepTransferMixTests(unittest.TestCase):
    def test_complete_public_report(self):
        actual = study.report()
        raw = (study.ROOT / "docs/SLEEP-TRANSFER-MIX-RESULTS.json").read_bytes()
        self.assertEqual(raw, (json.dumps(actual, sort_keys=True, indent=2, allow_nan=False,
                                          default=float) + "\n").encode())
        full, context = (actual["retained"][key] for key in study.SCOPES)
        self.assertEqual(full["difference"], Fraction(644, 39835) - Fraction(8575, 408916))
        self.assertEqual(context["difference"], Fraction(646, 39741) - Fraction(7114, 194374))
        self.assertLess(full["telemetryAtCassetteMix"], 0)
        self.assertGreater(full["telemetryGain"], 0)
        self.assertEqual(actual["allRatedSensitivity"]["bounds"]["difference"],
                         [Fraction(644 + missing, 42691) - Fraction(8575, 408916) for missing in (-2856, 2856)])

    def test_source_pin_and_plan_pin_before_parsing(self):
        hashes, _ = study.references()
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            first = next(iter(hashes))
            (root / "docs").mkdir()
            (root / study.PLAN).write_bytes((study.ROOT / study.PLAN).read_bytes())
            (root / first).write_bytes((study.ROOT / first).read_bytes() + b" ")
            with self.assertRaisesRegex(ValueError, first):
                study.references(root)
            (root / study.PLAN).write_text("unapproved", encoding="utf8")
            with self.assertRaisesRegex(ValueError, study.PLAN):
                study.references(root)

    def test_inconsistent_evidence_stops_replay(self):
        _, original = study.references()
        for source, path, new in [
            ("sleep-telemetry-evidence", ("sourceFeatures",), "wrong"),
            ("sleep-telemetry-evidence", ("audit", "movement"), 0),
            ("sleep-telemetry-evidence", ("scopes", "full", "paired", "people"), 44),
            ("sleep-telemetry-evidence", ("scopes", "full", "paired", "stages", 0, "lost"), True),
            ("sleep-linear-evidence", ("scopes", "full", "models", "combined", "confusion", 2, 2), 0),
            ("sleep-linear-evidence", ("scopes", "full", "models", "eeg", "accuracy"), 0),
            ("sleep-linear-stages-evidence", ("scopes", "sleepContext", 0, "corrected"), 0),
            ("SLEEP-CHECKPOINT-RESULTS", ("scopes", "sleepContext", "confusion", 0, 1), 0),
            ("SLEEP-COVERAGE-RESULTS", ("stageResults", 0, "excluded"), -1),
            ("SLEEP-COVERAGE-RESULTS", ("stageResults", 2, "agreement", "gain", "net"), 1),
        ]:
            with self.subTest(source=source, path=path):
                data = deepcopy(original)
                row = data[source]
                for k in path[:-1]:
                    row = row[k]
                row[path[-1]] = new
                with self.assertRaises(ValueError):
                    study.check_sources(data)

    def test_changed_context_cell_despite_unchanged_diagonal_and_total(self):
        _, data = study.references()
        row = data["sleep-telemetry-evidence"]["scopes"]["sleepContext"]["models"]["eeg"]["confusion"][1]
        row[0] -= 1
        row[2] += 1
        with self.assertRaisesRegex(ValueError, "nested"):
            study.check_sources(data)

    def test_composition_only_and_gain_only(self):
        base = ([2] * 5, [1, -1, 1, -1, 0])
        changed_shares = ([4, 2, 2, 2, 2], [2, -1, 1, -1, 0])
        changed_gains = ([2] * 5, [-1, 1, -1, 1, -2])
        for result, parts in ((study.compare(base, changed_shares), (Fraction(1, 12), 0)),
                              (study.compare(base, changed_gains), (0, Fraction(-1, 5)))):
            for method in ("sharesFirst", "gainsFirst", "symmetric"):
                self.assertEqual(result[method], dict(composition=parts[0], withinStage=parts[1]))

    def test_reversing_the_comparison_switches_paths_and_signs(self):
        groups, _ = study.check_sources(study.references()[1])
        for a, b in groups.values():
            direct, reverse = study.compare(a, b), study.compare(b, a)
            for left, right in (("sharesFirst", "gainsFirst"), ("gainsFirst", "sharesFirst"),
                                ("symmetric", "symmetric")):
                for key in ("composition", "withinStage"):
                    self.assertEqual(direct[left][key], -reverse[right][key])

    def test_bounds_agree_with_every_assignment_in_a_small_problem(self):
        # Check interior assignments as well as the corners using path differences.
        base = ([4, 2, 2, 2, 2], [2, -1, 1, -1, 0])
        target = ([1, 3, 3, 1, 1], [-1, 1, -1, 1, 0])
        result = study.all_rated(base, target, [1] * 5)
        self.assertEqual(result["assignments"], 32)
        explicit = {key: [] for key in result["bounds"]}
        for outcomes in product((-1, 0, 1), repeat=5):
            observed = [x + y for x, y in zip(target[1], outcomes)]
            rated = [2, 4, 4, 2, 2]
            cc, tt = Fraction(sum(base[1]), 12), Fraction(sum(observed), 14)
            ct = sum(Fraction(n * k, 12 * r) for n, k, r in zip(base[0], observed, rated))
            tc = sum(Fraction(r * k, 14 * n) for n, k, r in zip(base[0], base[1], rated))
            explicit["telemetryGain"].append(tt)
            explicit["difference"].append(tt - cc)
            explicit["telemetryAtCassetteMix"].append(ct)
            explicit["composition"].append(((tc - cc) + (tt - ct)) / 2)
            explicit["withinStage"].append(((ct - cc) + (tt - tc)) / 2)
        for key, samples in explicit.items():
            self.assertEqual(result["bounds"][key], [min(samples), max(samples)])

    def test_no_missing_epochs_collapses_limits(self):
        groups, _ = study.check_sources(study.references()[1])
        pair = groups["full"]
        direct = study.compare(*pair)
        for key, bounds in study.all_rated(*pair, [0] * 5)["bounds"].items():
            expected = direct[key] if key in direct else direct["symmetric"][key]
            self.assertEqual(bounds, [expected] * 2)


if __name__ == "__main__":
    unittest.main()
