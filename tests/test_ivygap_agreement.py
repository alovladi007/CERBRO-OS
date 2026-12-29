import csv
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import ivygap_agreement as study


def fixture(a, b, i):
    """Synthetic set volumes for testing. No patient information."""
    return dict(DICE=str(2*i/(a+b)), Jaccard=str(i/(a+b-i)), Precision=str(i/a), Sensitivity=str(i/b),
                VolumeSimilarity=str(2*(b-a)/(b+a)), Overlap=str(i/a), FalseNegativeError=str(1-i/a),
                FalsePositiveError=str(1-i/b))


def table(change=None):
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=study.HEADER)
    writer.writeheader()
    for i in range(29):
        row = {"SubjectID": f"synthetic{i}"}
        for region in study.REGIONS:
            zero = i == 0 and region in ("ET", "NET", "TC")
            cells = fixture(8, 8, 0 if zero else 6)
            if region == "WT":
                cells.update(Precision="0.9", Sensitivity="0.9")  # reproduce the specified class of failure
            row.update({f"{key}_{region}": value for key, value in cells.items()})
        if change:
            change(i, row)
        writer.writerow(row)
    return stream.getvalue().encode("utf-8")


def released():
    s = (ROOT/"web/lib/ivygap-agreement-evidence.mjs").read_text().strip()
    if not s.startswith("export const ivygapAgreement = ") or not s.endswith(";"):
        raise ValueError("Invalid evidence module")
    return json.loads(s.split(" = ", 1)[1][:-1])


class AgreementTests(unittest.TestCase):
    def test_every_pair_of_nonempty_five_bit_masks(self):
        for a in range(1, 32):
            for b in range(1, 32):
                left, right, shared = a.bit_count(), b.bit_count(), (a & b).bit_count()
                record = study.measurement("ET", fixture(left, right, shared))
                swapped = study.measurement("ET", fixture(right, left, shared))
                self.assertEqual(record, swapped)
                if not shared:
                    self.assertEqual(record, {"status": "zeroDice"})
                    continue
                self.assertEqual(record["status"], "valid")
                self.assertAlmostEqual(record["loss"], (a ^ b).bit_count()/(left+right))
                self.assertAlmostEqual(record["mismatch"], abs(left-right)/(left+right))
                self.assertAlmostEqual(record["residual"], 2*min((a & ~b).bit_count(), (b & ~a).bit_count())/(left+right))
                self.assertAlmostEqual(record["residual"] + record["mismatch"], record["loss"])

    def test_equal_size_shift_nested_and_cutoff_boundaries(self):
        r = study.measurement("ED", fixture(5, 5, 4))
        self.assertAlmostEqual(r["residual"], .2)
        self.assertTrue(r["close"])
        self.assertFalse(r["low"])  # strict Dice cutoff
        self.assertAlmostEqual(study.measurement("ED", fixture(3, 5, 3))["residual"], 0)
        exact = study.decompose(".1995", str(.1995/1.8005), ".19", ".21", ".10")
        self.assertTrue(exact["close"])
        self.assertTrue(exact["low"])
        self.assertFalse(study.measurement("TC", fixture(9, 11, 4))["close"])
        rounded = study.decompose(".666667", ".5", ".5", "1", "-.666667")
        self.assertEqual(rounded["residual"], 0)
        self.assertTrue(rounded["corrected"])

    def test_missing_sentinels_and_malformed_data(self):
        for x in ("", "NaN", "na", "-Inf", "1.79769e308"):
            self.assertEqual(study.decompose("0.5", "0.333333", x, ".5", "0"), {"status": "missing"})
        self.assertEqual(study.decompose("0", "0", "NaN", "0", "-2"), {"status": "zeroDice"})
        self.assertEqual(study.decompose(".000001", "0", "0", "0", "0"), {"status": "undefined"})
        for x in ("1_0", "-0.2", "a", "3", "1.1", "2e8", "0,2"):
            with self.assertRaises(ValueError):
                study.number(x)
        for args in [("0", "0", ".1", "0", "-2"), ("1", "1", ".5", "1", "0"), ("1", "1", "0", "0", "0"),
                     ("1", ".9", "1", "1", "0"), ("1", "1", "1", "1", ".5")]:
            with self.assertRaises(ValueError):
                study.decompose(*args)

    def test_no_region_can_borrow_the_documented_WT_exception(self):
        cells = fixture(4, 4, 3)
        with self.assertRaises(ValueError):
            study.measurement("WT", cells)
        cells.update(Precision=".9", Sensitivity=".9")
        self.assertEqual(study.measurement("WT", cells), {"status": "failure"})
        with self.assertRaises(study.HarmonicMismatch):
            study.measurement("ET", cells)
        cells["Overlap"] = ".6"
        with self.assertRaises(study.HarmonicMismatch):
            study.measurement("WT", cells)
        clean = fixture(4, 4, 3)
        clean["FalsePositiveError"] = ".5"
        self.assertEqual(study.measurement("ET", clean), {"status": "extraFailure"})

    def test_duplicate_keys_stop_changes_width_and_extra_failure_suppression(self):
        raw = table()
        rows = study.parse(raw)
        self.assertEqual(len(rows), 29)
        for bad in [raw.replace(b"synthetic0", b"synthetic1"), raw.replace(b"synthetic0", b""),
                    raw.replace(b"synthetic0", b"synthetic0,extra"), raw.replace(b"Jaccard_ET", b"DICE_ET"),
                    b"\n".join(raw.splitlines()[:-1]), table(lambda i, r: r.update(DICE_ET=".7")),
                    table(lambda i, r: r.update(Precision_WT=".75", Sensitivity_WT=".75"))]:
            with self.assertRaises(ValueError):
                study.parse(bad)
        damaged = study.parse(table(lambda i, r: r.update(Overlap_ET=".1") if i == 1 else None))
        failed = study.aggregate([x["ET"] for x in damaged])
        self.assertEqual(set(failed), {"status", "counts"})
        self.assertEqual(failed["counts"]["failed"], 1)
        self.assertEqual(failed["status"], "withheld")

    def test_person_means_missing_bounds_bootstrap_and_threshold_denominators(self):
        data = [study.measurement("ED", fixture(*sizes)) for sizes in [(10, 10, 9), (100, 100, 40), (2, 6, 2)]]
        report = study.aggregate(data)
        self.assertEqual(report["joint"], study.fraction(1, 3))
        self.assertEqual(report["amongClose"], study.fraction(1, 2))
        self.assertAlmostEqual(report["means"]["residual"]["value"], .7/3)
        np.testing.assert_allclose(report["residualBounds"], [.7/31, 28.7/31])
        np.testing.assert_allclose(report["means"]["residual"]["bootstrap95"], [0, .6], atol=1e-15)
        self.assertEqual(report, study.aggregate(data))
        self.assertEqual(study.aggregate(data[:1])["status"], "withheld")
        self.assertIsNone(study.aggregate(data[2:]*2)["amongClose"]["value"])
        self.assertIsNone(study.fraction(0, 0)["wilson95"])
        np.testing.assert_allclose(study.fraction(1, 2)["wilson95"], [.0945312, .9054688], atol=1e-7)
        with self.assertRaises(ValueError):
            study.fraction(2, 1)

    def test_unsafe_corrupt_or_wrong_archive(self):
        with TemporaryDirectory() as temp:
            path = Path(temp)/"input.zip"
            path.write_bytes(b"broken")
            path.chmod(0o600)
            with self.assertRaises(ValueError):
                study.source(path)
            with path.open("wb") as f:
                f.truncate(17190100)
            with self.assertRaisesRegex(ValueError, "digest"):
                study.source(path)
            link = path.with_suffix(".lnk")
            link.symlink_to(path)
            with self.assertRaisesRegex(ValueError, "private"):
                study.source(link)
            path.chmod(0o644)
            with self.assertRaisesRegex(ValueError, "private"):
                study.source(path)

    def test_published_decisions_digests_and_group_only_output(self):
        evidence = released()
        for name in ("PLAN", "STOP", "AMENDMENT"):
            digest = sha256((ROOT/f"docs/IVYGAP-AGREEMENT-{name}.md").read_bytes()).hexdigest()
            self.assertEqual(digest, getattr(study, name + "_SHA"))
            field = "protocol" if name == "PLAN" else name.lower()
            self.assertEqual(evidence[field], getattr(study, name))
        self.assertEqual(evidence["digests"], dict(archive=study.ARCHIVE, table=study.TABLE))
        self.assertEqual(evidence["coverage"], dict(people=37, paired=31, table=29, absent=2, unpaired=6))
        self.assertNotRegex(json.dumps(evidence), r"SubjectID|\.nii|\.dcm|\.csv|/workspace/|[sS]ubject[Kk]ey|patientId")
        self.assertEqual(evidence["contrast"]["status"], "withheld")
        self.assertEqual(set(evidence["contrast"]), {"status", "reason"})
        for key in study.REGIONS:
            r = evidence["regions"][key]
            self.assertEqual(sum(r["counts"].values()), 29)
            if key == "WT":
                self.assertEqual(r["status"], "withheld")
                self.assertEqual(set(r), {"status", "counts"})
                self.assertEqual(r["counts"]["failed"], 29)
                continue
            self.assertEqual(r["status"], "reported")
            self.assertEqual(r["counts"]["validated"], 29 if key == "ED" else 28)
            self.assertEqual(r["joint"]["total"], r["counts"]["validated"])
            self.assertEqual(r["joint"]["cases"], r["amongClose"]["cases"])
            self.assertEqual(r["volumeClose"], r["amongClose"]["total"])
            self.assertAlmostEqual(r["means"]["loss"]["value"], 1-r["means"]["dice"]["value"])
            self.assertAlmostEqual(r["means"]["loss"]["value"],
                r["means"]["mismatch"]["value"] + r["means"]["residual"]["value"], delta=study.TOL)
            self.assertAlmostEqual(np.ptp(r["residualBounds"]), (31-r["counts"]["validated"])/31)

    @unittest.skipUnless(os.environ.get("CEREBRO_IVYGAP_ZIP"), "private IvyGAP segmentation archive not supplied")
    def test_private_replay(self):
        self.assertEqual(study.run(Path(os.environ["CEREBRO_IVYGAP_ZIP"])), released())


if __name__ == "__main__":
    unittest.main()
