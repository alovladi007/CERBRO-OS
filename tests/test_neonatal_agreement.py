import csv
import io
import json
import os
from pathlib import Path
import sys
import unittest

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import neonatal_agreement as study


class AgreementTests(unittest.TestCase):
    def test_release_file_allowlist_and_damaged_cache(self):
        self.assertEqual(len(study.source.PINS), 4)
        self.assertIn("annotations_2017_A_fixed.csv", study.source.PINS)
        self.assertEqual(sum(v[0] for v in study.source.PINS.values()), 4921891)
        for file in ["annotations_2017_A.csv", "clinical_information.csv", "eeg1.edf", "../annotations_2017.mat"]:
            with self.assertRaises(ValueError):
                study.source.fetch(file)
        with self.assertRaises(ValueError):
            study.source.check(study.source.MAT, b"0" * 12889)

    def test_headers_zeros_and_absent_cells_have_distinct_meanings(self):
        def payload(value="NaN", first=1):
            out = io.StringIO()
            writer = csv.writer(out)
            writer.writerow(range(first, first + 79))
            writer.writerow(["0"] * 79)
            writer.writerow(["1", value, "", "NA"] + ["0"] * 75)
            return out.getvalue().encode()
        result = study.csv_columns(payload())
        np.testing.assert_array_equal(result[0], [0, 1])
        np.testing.assert_array_equal(result[1:4, 1], [-1, -1, -1])
        np.testing.assert_array_equal(result[4], [0, 0])
        for raw in [payload("2"), payload("true"), payload(first=0), payload() + b"0,1\r\n"]:
            with self.assertRaises(ValueError):
                study.csv_columns(raw)
        np.testing.assert_array_equal(study.binary(np.array([0., 1., np.nan])), [0, 1, -1])
        for bad in (-1., 2., .5, np.inf):
            with self.assertRaises(ValueError):
                study.binary(np.array([bad]))

    def test_a_single_global_alignment_is_required(self):
        data = np.array([[0, 1, 0], [1, 0, 1], [0, 0, -1]], dtype=np.int8)
        mat = [data.copy() for _ in range(79)]
        csvs = [np.tile([*data[j], -1, -1], (79, 1)).astype(np.int8) for j in [2, 0, 1]]
        series, padding = study.align(csvs, mat)
        self.assertEqual(padding, 2 * 3 * 79)
        np.testing.assert_array_equal(series[0], data[[2, 0, 1]])
        csvs[0][1, 2] = 0
        with self.assertRaisesRegex(ValueError, "differ"):
            study.align(csvs, mat)
        csvs[0][1, 2] = -1
        csvs[1][0, 3] = 0
        with self.assertRaisesRegex(ValueError, "outside recording"):
            study.align(csvs, mat)
        csvs[1][0, 3] = -1
        mat[13] = mat[13][[2, 1, 0]]
        with self.assertRaisesRegex(ValueError, "differ"):
            study.align(csvs, mat)
        with self.assertRaises(ValueError):
            study.align(csvs, mat[:78])

    def test_explicit_pair_and_three_observer_vote_accounting(self):
        data = np.array([[0, 0, 1, 1], [0, 1, 0, 1], [0, 1, 1, 1]])
        votes, rows = study.recording(data)
        np.testing.assert_array_equal(votes, [1, 0, 2, 1])
        np.testing.assert_array_equal(rows[:, :4], [[1, 1, 1, 1], [1, 1, 0, 2], [1, 1, 0, 2]])
        result = study.summary(rows.sum(axis=0))
        self.assertEqual(result["pairSeconds"], 12)
        self.assertEqual(result["disagreements"], 4)
        self.assertEqual(result["close"]["within1"], 4)
        self.assertEqual(result["pooled"]["positiveAgreement"], 10/14)
        self.assertEqual(result["pooled"]["negativeAgreement"], 6/10)
        self.assertEqual(result["control"]["excluded"], 4)
        self.assertIsNone(result["pooled"]["controlDifference"])
        for index in (0, 1, 2, 3, 4, 7, 8):
            wrong = rows.copy()
            wrong[0, index] += 3
            with self.assertRaises(ValueError):
                study.validate(votes, wrong)

    def test_no_wrap_or_bridging_over_missing_ratings(self):
        binary = np.zeros(24, dtype=np.int8)
        binary[0] = 1
        self.assertEqual(study.nearby(binary, np.array([1, 5, 6, 10, 23]), study.RADII).tolist(), [1, 2, 4])
        track = np.zeros((3, 24), dtype=np.int8)
        track[0, 0] = track[1, 2] = 1
        a = study.recording(track)[1]
        self.assertEqual(a[0, 5], 2)
        track[2, 1] = -1  # a gap in C removes common support for AB too
        votes, b = study.recording(track)
        self.assertEqual(votes.sum(), 23)
        self.assertEqual(b[0, 5], 0)
        self.assertEqual(b[0, 7], 1)  # later 22-second block qualifies at the cutoff
        with self.assertRaises(ValueError):
            study.recording(np.full((3, 10), -1, dtype=np.int8))
        with self.assertRaises(ValueError):
            study.recording(np.full((3, 10), 2, dtype=np.int8))

    def test_shift_control_uses_fixed_discordant_positions_and_minimum_length(self):
        track = np.zeros((3, 22), dtype=np.int8)
        track[0, 0] = track[1, 11] = 1
        a = study.recording(track)[1][0]
        self.assertEqual(a[7:].tolist(), [2, 0, 2])
        self.assertEqual(study.rates(a)["controlDifference"], -1)
        self.assertEqual(study.recording(track[:, :21])[1][0, 7], 0)

    def test_undefined_and_equal_recording_means(self):
        flat = np.zeros((3, 180), dtype=np.int8)
        first = flat.copy()
        first[0, 0] = 1
        second = np.ones((3, 30), dtype=np.int8)
        second[0, 1:11] = 0
        summary = study.summarize([flat] * 77 + [first, second], 0)
        self.assertEqual(summary["means"]["within5"]["defined"], 2)
        self.assertEqual(summary["means"]["within5"]["undefined"], 77)
        self.assertEqual(summary["means"]["within5"]["value"], .5)
        self.assertAlmostEqual(summary["all"]["pooled"]["within5"], 20/22)
        self.assertIsNone(study.rates(study.recording(flat)[1][0])["positiveAgreement"])
        self.assertIsNone(study.rates(study.recording(1 - flat)[1][0])["negativeAgreement"])
        self.assertIsNone(study.estimate([None, None])["value"])
        self.assertIsNone(study.estimate([0., None])["bootstrap95"])
        self.assertEqual(study.estimate([0., 1.]), study.estimate([0., 1.]))
        with self.assertRaises(ValueError):
            study.summarize([flat] * 78, 0)

    def test_public_aggregate_reconciles_exact_pairs_control_support_and_undefined_values(self):
        path = Path(study.__file__).resolve().parents[1] / "web/lib/neonatal-agreement-evidence.mjs"
        module = path.read_text().strip()
        self.assertTrue(module.startswith("export const neonatalAgreement = ") and module.endswith(";"))
        self.assertNotRegex(module, r"\\.edf|clinical_information|studyID|patient|recordingId|eventTimes")
        report = json.loads(module.split(" = ", 1)[1][:-1])
        self.assertEqual(report["protocol"], study.PLAN)
        self.assertEqual(report["files"], study.source.SHA256)
        self.assertEqual(report["coverage"], dict(complete=402825, incomplete=0, seconds=402825,
            ratings=1208475, csvDataCells=3653592, csvPaddingCells=2445117, observers=3, recordings=79,
            missingRatings=[0, 0, 0]))
        rows = []
        for pair in study.GROUPS:
            target = report["pairs"][pair]
            close, control = target["close"], target["control"]
            row = target["cells"][0] + target["cells"][1] + [close[k] for k in ("within1", "within5", "within10")]
            row += [control[k] for k in ("eligible", "observed", "displaced")]
            rows.append(row)
            self.assertEqual(study.summary(row), target)
        array = np.array(rows)
        study.validate(np.array(report["votes"]), array)
        self.assertEqual(study.summary(array.sum(axis=0)), report["all"])
        self.assertEqual(set(study.METRICS), set(report["means"]))
        means = report["means"]
        for key, result in means.items():
            self.assertEqual(result["defined"] + result["undefined"], 79)
            self.assertEqual(result["defined"], 79 if key in ("agreement", "negativeAgreement") else 57)
            lo, hi = result["bootstrap95"]
            self.assertTrue(-1 <= lo <= hi <= 1)
        self.assertEqual(means["within5"], means["controlObserved"])
        self.assertAlmostEqual(means["controlDifference"]["value"],
                               means["controlObserved"]["value"] - means["controlDisplaced"]["value"])


    @unittest.skipUnless(os.environ.get("CEREBRO_NEONATAL_CACHE"), "private annotation cache not supplied")
    def test_private_replay(self):
        path = Path(study.__file__).resolve().parents[1] / "web/lib/neonatal-agreement-evidence.mjs"
        expected = json.loads(path.read_text().strip().split(" = ", 1)[1][:-1])
        actual = study.run(Path(os.environ["CEREBRO_NEONATAL_CACHE"]))
        self.assertEqual(actual, expected)


if __name__ == "__main__":
    unittest.main()
