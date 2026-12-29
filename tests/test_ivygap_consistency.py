"""Generated counting examples and pinned public artifacts only. Never open a research archive."""
from copy import deepcopy
import csv
from fractions import Fraction as F
from hashlib import sha256
import io
from itertools import product
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import ivygap_consistency as audit

prior = audit.load_original()


def invented(scale=1, pooled=True):
    """Three foreground labels and background. Use asymmetric errors in both directions."""
    matrix = [[8, 1, 1, 0], [1, 12, 3, 2], [2, 0, 15, 1], [1, 1, 2, 23]]
    out = {}
    for name, group in zip(audit.REGIONS, ({0}, {1}, {2}, {0, 1}, {0, 1, 2}), strict=True):
        bins = [0]*4
        for i, j in product(range(4), repeat=2):
            bins[2*int(i in group)+int(j in group)] += scale*matrix[i][j]
        tn, fn, fp, tp = bins
        same = sum(matrix[i][i]*scale for i in group) if pooled and name == "WT" else tp
        margins = 2*tp+fp+fn
        out[name] = dict(Precision=F(tp, tp+fp), Sensitivity=F(tp, tp+fn), Accuracy=F(tp+tn, sum(bins)),
                         Specificity=F(tn, tn+fp), DICE=F(2*same, margins), Jaccard=F(same, margins-same))
    return out


def generated_table(change=None):
    """Invent all cells. Mimic previously declared support without using any measurements."""
    output = io.StringIO()
    writer = csv.DictWriter(output, fieldnames=prior.HEADER)
    writer.writeheader()
    for i in range(29):
        person = {"SubjectID": "generated"+str(i)}
        for region, fields in invented().items():
            p, s, d = fields["Precision"], fields["Sensitivity"], fields["DICE"]
            # D = 2*shared/(A+B). Sensitivity and precision use binary
            # intersections, reported overlap and errors use matched labels.
            h = 2*p*s/(p+s)
            fields.update(Overlap=s*d/h, FalseNegativeError=1-s*d/h, FalsePositiveError=1-p*d/h,
                          VolumeSimilarity=2*(s-p)/(s+p), Hausdorff=1)
            if i == 0 and region in ("ET", "TC", "NET"):
                fields.update(DICE=0, Jaccard=0, Precision=0, Sensitivity=0)
            for key, value in fields.items():
                person[key+"_"+region] = str(float(value))
        if change:
            change(i, person)
        writer.writerow(person)
    return output.getvalue().encode()


def selective(i, person):
    if i == 0 or i > 3:
        person["Accuracy_ED"] = "NaN"
    elif i == 1:
        person["Specificity_TC"] = "na"


def generated_report():
    # Build an in-memory serialization fixture without constructing a research release.
    counts = dict.fromkeys(audit.CATEGORIES, 0)
    counts["pooledOnly"] = 2
    data = dict(excluded=dict(zeroDice=1, missing=26, nonpositive=0), primary=audit.partition(counts),
                specificity=dict(missing=1, matchedPrimary=dict(status="suppressed", support=1),
                                 constrained=dict(status="suppressed", support=1)))
    return audit.report(audit.published(prior), audit.verify_sources(), audit.RUNTIME.copy(), audit.CHECKED.copy(), data)


class AlgebraTests(unittest.TestCase):
    def test_exhaustive_integer_merge_bound_and_generated_protocol_controls(self):
        self.assertEqual(audit.controls(), audit.CHECKED)
        self.assertEqual(audit.CHECKED["integerMergeChecks"], 2624)

    def test_independently_counted_labels_common_units_and_asymmetric_errors(self):
        self.assertEqual(invented(), invented(scale=13465))
        for pooled, result in ((True, "pooledOnly"), (False, "binaryOnly")):
            row = invented(scale=7, pooled=pooled)
            self.assertEqual(audit.category(audit.decisions(row, True)), result)
            if pooled:
                row["WT"]["Jaccard"] = invented(pooled=False)["WT"]["Jaccard"]
                self.assertEqual(audit.category(audit.decisions(row, False)), "neither")

    def test_merge_can_fail_when_every_isolated_region_fits(self):
        fields = audit.example()
        fields["TC"] = dict(Precision=F(1, 2), Sensitivity=F(1, 2), Accuracy=F(1, 2),
                            Specificity=F(1, 2), DICE=F(1, 2), Jaccard=F(1, 3))
        bits = audit.decisions(fields, False)
        self.assertEqual(bits[:5], (True,)*5)
        self.assertEqual(audit.category(bits), "hierarchyFailure")
        self.assertFalse(any(bits[5:]))

    def test_separate_background_constraint_can_exclude_a_joint_fit(self):
        row = invented()
        row["ET"]["Specificity"] = F(0)
        self.assertEqual(audit.category(audit.decisions(row, False)), "pooledOnly")
        self.assertEqual(audit.category(audit.decisions(row, True)), "localFailure")

    def test_closed_exact_boundaries_and_tampered_primal(self):
        fields = audit.example(False)
        values = [F(1, 2), F(1), F(1, 2), F(1, 2), F(1, 2)]
        fields["ED"]["DICE"] = 1-audit.RADIUS
        audit.verify_primal(fields, True, "ED", None, values)
        fields["ED"]["DICE"] -= F(1, 10**30)
        with self.assertRaises(audit.Stop):
            audit.verify_primal(fields, True, "ED", None, values)
        fields = invented()
        matrix = audit.constraints(fields, True, None, "pooled")
        positive, witness = audit.simplex(matrix)
        self.assertTrue(positive)
        audit.verify_primal(fields, True, None, "pooled", witness)
        witness[11] = F(0)
        with self.assertRaises(audit.Stop):
            audit.verify_primal(fields, True, None, "pooled", witness)

    def test_exact_zero_bound_dual_degeneracy_and_deterministic_ties(self):
        # t <= x, x <= t, x <= 0. The last condition prevents any positive t.
        rows = [(1, -1, 0), (-1, 1, 0), (0, 1, 0), (0, 1, 0), (0, 1, 1)]
        positive, dual = audit.simplex(rows)
        self.assertFalse(positive)
        audit.verify_dual(rows, dual)
        self.assertEqual(dual, [F(1), F(0), F(1), F(0), F(0)])
        for bad in ([F(0)]*5, dual[:-1], dual[:-1]+[F(-1)], dual[:-1]+[F(1)]):
            with self.assertRaises(audit.Stop):
                audit.verify_dual(rows, bad)
        with patch.object(audit, "PIVOT_LIMIT", 1), self.assertRaises(audit.Stop):
            audit.simplex(rows)
        with self.assertRaises(audit.Stop):
            audit.simplex([(-1, 0)])

    def test_independent_tiny_programs(self):
        # Compare the dictionary objective with analytic optima including tiny margins.
        for a, b, n in product((1, 2, 11), (0, 1, 5), (1, 10**31)):
            rows = [(a, -b, 0), (1, 0, 1), (0, n, 1)]
            positive, vector = audit.simplex(rows)
            self.assertEqual(positive, b > 0)
            if positive:
                self.assertEqual(vector[0], min(F(1), F(b, a*n)))
            else:
                audit.verify_dual(rows, vector)


class AccountingTests(unittest.TestCase):
    def test_published_aggregate_matches_locked_operator_and_prior_decisions(self):
        raw = (audit.ROOT/"docs/IVYGAP-CONSISTENCY-RESULTS.json").read_bytes()
        self.assertEqual(sha256(raw).hexdigest(), "0327ca7328fa7a7e97ea47ca53dd8f7c44b8fd83c72d5ea3c9e0ec3278205c2b")
        receipt = json.loads(raw)
        self.assertEqual(audit.encode(receipt), raw)
        self.assertEqual(receipt["codeSha256"], sha256(audit.HERE.read_bytes()).hexdigest())
        self.assertEqual(receipt["prior"]["failedIdentities"], 29)
        self.assertEqual([receipt["prior"][k] for k in ("wholeTumor", "pairedContrast")], ["withheld"]*2)
        results = receipt["results"]
        self.assertEqual(results["excluded"], dict(zeroDice=1, missing=0, nonpositive=0))
        self.assertEqual(results["primary"]["support"], 28)
        self.assertEqual(results["primary"]["counts"]["pooledOnly"], 28)
        self.assertEqual(results["specificity"], dict(missing=0, matchedPrimary=results["primary"],
                                                       constrained=results["primary"]))

    def test_synthetic_csv_hierarchy_joint_exclusions_and_matched_support(self):
        rows = audit.parse(generated_table(selective), prior)
        self.assertIsNone(rows[1]["TC"]["Specificity"])
        self.assertNotIn("SubjectID", rows[0])
        data = audit.summarize(rows)
        self.assertEqual(data["excluded"], dict(zeroDice=1, missing=25, nonpositive=0))
        self.assertEqual(data["primary"]["counts"]["pooledOnly"], 3)
        self.assertEqual(data["specificity"]["matchedPrimary"]["support"], 2)
        self.assertEqual(data["specificity"]["constrained"]["counts"]["pooledOnly"], 2)
        self.assertEqual(data["specificity"]["missing"], 1)
        rows[1]["WT"]["Precision"] = F(0)
        self.assertEqual(audit.exclusion(rows[1]), "nonpositive")
        rows[1]["ET"]["Accuracy"] = None
        self.assertEqual(audit.exclusion(rows[1]), "missing")

    def test_header_key_sentinels_and_numeric_validation_before_exclusions(self):
        raw = generated_table()
        self.assertEqual(set(audit.parse(raw, prior)[0]), set(audit.REGIONS))
        for bad in (raw.replace(b"generated0,", b"generated1,"), raw.replace(b"DICE_ET", b"DICE_WT"),
                    raw.rstrip().rsplit(b"\n", 1)[0],
                    generated_table(lambda i, row: row.update(Accuracy_TC="1.001") if i == 0 else None),
                    generated_table(lambda i, row: row.update(Specificity_ET="one"))):
            with self.assertRaises(ValueError):
                audit.parse(bad, prior)

    def test_contradiction_gate_strict_monotonicity_and_suppression(self):
        empty = dict.fromkeys(audit.CATEGORIES, 0)
        self.assertEqual(audit.partition(dict(empty, neither=1)), dict(support=1, status="suppressed"))
        for field in ("binaryOnly", "both"):
            with self.assertRaises(audit.Stop):
                audit.partition(dict(empty, **{field: 1}))
        with patch.object(audit, "decisions", side_effect=[(False,)*8, (True,)*8]), self.assertRaises(audit.Stop):
            audit.summarize([invented()]*29)
        with self.assertRaises(audit.Stop):
            audit.summarize([])

    def test_output_whitelist_and_no_row_diagnostics(self):
        fixture = generated_report()
        raw = audit.encode(fixture)
        self.assertEqual(json.loads(raw), fixture)
        self.assertEqual(raw[-2:], b"}\n")
        self.assertEqual(audit.encode(deepcopy(fixture)), raw)
        self.assertNotRegex(raw.decode(), r"SubjectID|generated0|/workspace/|\boptimizer\b|\.csv|\.zip")
        for mutate in (lambda r: r.update(records=[]), lambda r: r["checks"].update(key="generated0"),
                       lambda r: r["results"]["primary"]["counts"].update(subject=1),
                       lambda r: r["results"]["specificity"]["constrained"].update(counts={}),
                       lambda r: r["prior"].update(wholeTumor="reported"),
                       lambda r: r["results"]["primary"].update(support=28)):
            tampered = deepcopy(fixture)
            mutate(tampered)
            with self.assertRaises(audit.Stop):
                audit.encode(tampered)

    def test_public_pins_and_failed_source_checks(self):
        original = audit.published(prior)
        self.assertEqual(original["contrast"]["status"], "withheld")
        self.assertEqual(original["regions"]["WT"]["counts"]["failed"], 29)
        self.assertEqual(audit.PLAN, "285522de994de0ca3725af55cbd8ecb98d87fd98")
        self.assertEqual(audit.PINS["docs/IVYGAP-CONSISTENCY-PLAN.md"],
                         "ebcac14c668881133bd13e13cc57202d13e43a297aed31f20fbce6904f479f79")
        for name in audit.PINS:
            with patch.dict(audit.PINS, {name: "0"*64}), self.assertRaises(audit.Stop):
                audit.verify_sources()
        with patch.object(prior, "AMENDMENT", "0"*40), self.assertRaises(audit.Stop):
            audit.published(prior)

    def test_private_path_gate_on_empty_generated_file_only(self):
        with TemporaryDirectory() as directory:
            folder = Path(directory).resolve()
            file = folder/"generated"
            file.touch(mode=0o600)
            # Check file size, owner-only directory, aliases, Git and link gates independently.
            with self.assertRaises(audit.Stop):
                audit.check_path(file)
            original = file.stat()
            def synthetic_size(path):
                if path == file:
                    return SimpleNamespace(st_nlink=os.stat(path).st_nlink, st_mode=os.stat(path).st_mode,
                                           st_uid=original.st_uid, st_size=17_190_100)
                return os.stat(path)
            with patch.object(Path, "stat", synthetic_size):
                audit.check_path(file)
                for path, mode in ((file, 0o640), (folder, 0o750)):
                    path.chmod(mode)
                    with self.assertRaises(audit.Stop):
                        audit.check_path(file)
                    path.chmod(0o600 if path == file else 0o700)
                alias = folder/"alias"
                alias.symlink_to(file)
                with self.assertRaises(audit.Stop):
                    audit.check_path(alias)
                alias.unlink()
                alias.hardlink_to(file)
                with self.assertRaises(audit.Stop):
                    audit.check_path(file)
                alias.unlink()
                (folder/".git").touch()
                with self.assertRaises(audit.Stop):
                    audit.check_path(file)

    def test_resource_gates(self):
        for peak, cpu in ((204800, 0), (1000, 301)):
            over = SimpleNamespace(ru_maxrss=peak, ru_utime=cpu, ru_stime=0)
            with patch.object(audit.resource, "getrusage", return_value=over), self.assertRaises(audit.Stop):
                audit.budget()


if __name__ == "__main__":
    unittest.main()
