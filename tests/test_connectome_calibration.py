"""Generated controls for held-center EEG calibration. No private inputs are read."""
from copy import deepcopy
from hashlib import md5, sha256
import io
from itertools import combinations
import json
import math
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import numpy as np
from scipy.io import savemat

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import connectome_calibration as c


def cohort(sizes=(7, 8, 9, 10)):
    rng = np.random.default_rng(7132)
    h = np.repeat(np.arange(4), sizes)
    x = rng.normal(size=(len(h), 13)) + h[:, None]/5
    y = rng.normal(size=(len(h), 4)) + .11*x[:, :4] + h[:, None]/8
    x[:, 1] = 1.
    x[:, 3] *= 1e-12
    return c.Cohort(h, x, y)


def records(site, d=5):
    """Generated paired measurements, with empty singletons and a mix of two and three sessions."""
    rng = np.random.default_rng(89+list(c.SITES).index(site))
    people = []
    for i in range(c.SITES[site]):
        size = (3 if i < 23 else 2) if site == "64Ch3T" else 1
        sessions = []
        for j in range(size):
            methods = []
            for kind in ("hilb_Ortho", "cohi", "hilb_noOrtho"):
                bands = [dict(name=band, conn=rng.normal(size=d)) for band in c.BANDS]
                methods.append(dict(name=kind, bands=bands))
            label = "visit-"+str(j) if size > 1 else np.empty((0, 0))
            sessions.append(dict(sess_name=label, fMRI=rng.normal(size=d), EEG=methods))
        people.append(dict(name="synthetic-participant-"+str(i), atlas="desikan",
                           sess=sessions[0] if size == 1 else sessions))
    return people


def small_archive(folder):
    path = folder/c.NAME
    with ZipFile(path, mode="x") as stream:
        for site, name in c.MEMBERS.items():
            member = io.BytesIO()
            savemat(member, dict(subj=records(site)))
            stream.writestr(name, member.getvalue())
    raw = path.read_bytes()
    return dict(bytes=len(raw), md5=md5(raw, usedforsecurity=False).hexdigest(), sha256=sha256(raw).hexdigest())


class Inputs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.reader, cls.model = c.readers()

    def test_public_pins_and_binding(self):
        self.assertEqual(c.PROTOCOL, "728ee5c8a813edf84e4f69ce65d6422cc38a67c8")
        self.assertEqual(len(c.pins()), 10)
        self.assertEqual(c.prior_report()["overall"]["mse"], .04716283903918)
        self.assertEqual(c.FILE, self.reader.manifest()[c.NAME])
        code, lock = c.method()
        self.assertEqual(code[c.METHODS[1]], sha256(Path(__file__).read_bytes()).hexdigest())
        self.assertEqual(sha256(json.dumps(code, sort_keys=True, separators=(",", ":")).encode()).hexdigest(), lock)
        for name, value in (("PLAN_SHA", "0"*64), ("MODULES", c.MODULES[1:])):
            with patch.object(c, name, value), self.assertRaises(c.Stop):
                c.pins()
        with patch.object(c, "runtime"), patch.object(c, "read") as read, self.assertRaisesRegex(c.Stop, "lock"):
            c.run(Path("/unused"), "0"*64)
        read.assert_not_called()

    def test_structure_and_malformed_records(self):
        for site in ("64Ch1_5T", "64Ch3T"):
            raw = records(site)
            alt = np.empty((c.SCANS[site], 2, 5))
            keys, counts = self.reader.read_center(raw, site, "desikan", alt, set())
            def unpack(items, reference=alt, sizes=counts, names=keys):
                return c.paired(items, site, names, sizes, reference, (set(), set()), 5)
            eeg, fmri = unpack(raw)
            self.assertEqual(eeg.shape, (c.SITES[site], 25))
            self.assertEqual(fmri.shape, (c.SITES[site], 5))
            np.testing.assert_allclose(fmri[0], np.mean(alt[:counts[0], 1], axis=0))
            np.testing.assert_allclose(eeg[0, 10:15], np.mean(alt[:counts[0], 0], axis=0))
            for altered in ({"names": keys[::-1]}, {"sizes": counts[:-1]}, {"reference": alt+.1}):
                with self.assertRaises(c.Stop):
                    unpack(raw, **altered)
            first = raw[0]
            for altered in (dict(atlas="other"), dict(name=" "), dict(name=raw[1]["name"])):
                with self.assertRaises(c.Stop):
                    unpack([{**first, **altered}]+raw[1:])
            if site == "64Ch3T":
                for change in ("eeg", "fmri", "order", "label", "band", "nonfinite"):
                    changed = deepcopy(first)
                    a, b = changed["sess"][:2]
                    match = alt.copy()
                    if change == "eeg":
                        b["EEG"] = a["EEG"]
                        match[1, 0] = alt[0, 0]
                    elif change == "fmri":
                        b["fMRI"] = a["fMRI"]
                        match[1, 1] = alt[0, 1]
                    elif change == "order":
                        changed["sess"].reverse()
                    elif change == "label":
                        b["sess_name"] = " "+a["sess_name"]
                    elif change == "band":
                        a["EEG"][1]["bands"].reverse()
                    else:
                        b["EEG"][1]["bands"][0]["conn"][0] = np.nan
                    with self.assertRaises(c.Stop):
                        unpack([changed]+raw[1:], match)
        members = list(c.MEMBERS.values())
        for invalid in (members[:-1], members+[members[0]], members[:-1]+[members[0]], ["unlisted"]+members):
            with self.assertRaises(c.Stop):
                c.roster(invalid)
        seen = set()
        c.unique(np.array([0., 2.]), seen)
        with self.assertRaises(c.Stop):
            c.unique(np.array([-0., 2.]), seen)

    def test_small_generated_archive_full_controls_and_aggregate_only(self):
        with TemporaryDirectory() as folder, patch.object(c, "budget"), patch.object(c, "runtime", return_value={}):
            root = Path(folder).resolve()
            fake = small_archive(root)
            # Stub only release-specific dimensions, manifest, software and timing checks.
            with patch.object(c, "EDGES", 5), patch.object(c, "FILE", fake), \
                    patch.object(c, "readers", return_value=(self.reader, self.model)):
                sample = c.read(root, self.reader)
                self.assertEqual(sample.eeg.shape, (72, 25))
                self.assertEqual(sample.fmri.shape, (72, 5))
                published = self.model.describe(self.model.folds(*sample))
                with patch.object(c, "prior_report", return_value=published):
                    report = c.run(root, c.method()[1])
                raw = c.encode(report)
                self.assertEqual(raw, c.encode(json.loads(raw)))
                self.assertLessEqual(len(raw), 24576)
                self.assertTrue(raw.endswith(b"\n"))
                self.assertEqual(report["coverage"]["people"], 72)
                self.assertEqual(report["coverage"]["sessions"], 121)
                self.assertEqual(report["coverage"]["orderedComparisons"], sum(
                    n*math.comb(n-1, 4)*(n-5) for n in c.SITES.values()))
                self.assertEqual(report["coverage"]["targetPanels"], sum(
                    n*math.comb(n-1, 4) for n in c.SITES.values()))
                self.assertEqual(set(report["jackknife"]), set(c.STATISTICS))
                self.assertNotEqual(report["equalCenter"]["terms"], report["equalPerson"]["terms"])
                for value in (str(root), "synthetic-participant-", "visit-", "deletionValues", "predictions"):
                    self.assertNotIn(value.encode(), raw)
                with patch.object(c, "FILE", {**fake, "md5": "0"*32}), self.assertRaises(ValueError):
                    c.read(root, self.reader)
                location = root/c.NAME
                copy = root/"unverified.zip"
                location.rename(copy)
                location.symlink_to(copy)
                with self.assertRaises(c.Stop):
                    c.read(root, self.reader)
                location.unlink()
                copy.rename(location)
                root.chmod(0o750)
                with self.assertRaises(ValueError):
                    c.read(root, self.reader)
                root.chmod(0o700)

    def test_no_release_after_changed_prior(self):
        data = cohort()
        publication = self.model.describe(self.model.folds(*data))
        fitted = c.folds(data, self.model)
        c.verify_prior(fitted, publication)
        for metric in ("mse", "baseline", "wrong"):
            for site in (None, 0, 1, 2, 3):
                changed = deepcopy(publication)
                target = changed["overall"] if site is None else changed["sites"][site]
                target[metric] += 2e-12
                with patch.object(c, "components") as score, self.assertRaisesRegex(c.Stop, "Prior mismatch"):
                    c.analyze(data, self.model, changed)
                score.assert_not_called()
        with self.assertRaises(c.Stop):
            c.encode({"bad": "v"*25000})
        with self.assertRaises(ValueError):
            c.encode({"bad": math.nan})

    def test_budget_checks_enforce_strict_memory_cap_and_inclusive_cpu_limit(self):
        for kib, cpu, allowed in ((180*1024-1, 180., True), (180*1024, 1., False), (50000, 180.01, False)):
            stats = SimpleNamespace(ru_maxrss=kib, ru_utime=cpu-1., ru_stime=1.)
            with patch.object(c.resource, "getrusage", return_value=stats):
                if allowed:
                    c.budget()
                else:
                    with self.assertRaises(c.Stop):
                        c.budget()


class Numerics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.reader, cls.model = c.readers()

    def test_exact_expectations_and_symmetric_mismatch_control(self):
        self.assertEqual(c.controls()["enumeratedCases"], 6)
        rng = np.random.default_rng(765)
        for n in (6, 7, 9):
            m = rng.normal(size=4)
            p, y = rng.normal(size=(2, n, 4))
            sample = c.Fold(m, p, y)
            scores = c.components(sample)
            c.independent_panels(sample, scores)
            c.verify_invariance(sample, scores)
            matched, mismatched, variance = c.enumerate_panels(sample)
            self.assertAlmostEqual(matched, scores["calibrated"])
            self.assertAlmostEqual(mismatched, scores["calibratedMismatch"])
            self.assertAlmostEqual(variance, scores["panelVariance"])
            self.assertGreater(variance, 0.)
            # Independent per-target construction, including exclusion of every possible wrong row.
            original = np.mean([[np.mean((predicted-truth)**2) for predicted in p] for truth in y], axis=1)
            wrong = (np.mean(original)*n-np.mean((p-y)**2))/(n-1)
            self.assertAlmostEqual(wrong, scores["originalMismatch"])
            self.assertAlmostEqual(mismatched-matched, wrong-np.mean((p-y)**2))
            mean_loss = np.mean([np.mean((m+p[i]-np.delete(p, i, axis=0).mean(axis=0)-y[i])**2)
                                 for i in range(n)])
            self.assertAlmostEqual(mean_loss+variance, matched)
            self.assertGreater(matched, mean_loss)
            # Replacing all held predictions by the same map must recover the training mean arm.
            shared = c.components(c.Fold(m, np.ones_like(p), y))
            self.assertAlmostEqual(shared["calibrated"], scores["trainingMean"])
            self.assertAlmostEqual(shared["panelVariance"], 0.)

    def test_distinct_local_rows_control_and_training_only_scale(self):
        data = cohort()
        original = c.folds(data, self.model)
        c.check_leakage(data, original, self.model)
        for h, part in enumerate(original):
            # A change to one held EEG cannot alter another row's raw prediction.
            current = data.eeg.copy()
            current[np.flatnonzero(data.groups == h)[0]] *= 5
            altered = c.fold(data._replace(eeg=current), h, self.model)
            np.testing.assert_allclose(part.predictions[1:], altered.predictions[1:], rtol=0, atol=1e-12)
            self.assertFalse(np.allclose(part.predictions[0], altered.predictions[0]))
            np.testing.assert_array_equal(part.mean, data.fmri[data.groups != h].mean(axis=0))
        with patch.object(self.model, "weights", side_effect=lambda a, b: np.zeros((len(b), len(a)))):
            with self.assertRaises(c.Stop):
                c.folds(data, self.model)
        for bad in (data._replace(groups=np.zeros_like(data.groups)),
                    data._replace(eeg=np.full_like(data.eeg, np.nan)), data._replace(fmri=data.fmri[:-2])):
            with self.assertRaises(c.Stop):
                c.folds(bad, self.model)

    def test_unequal_groups_and_refitted_jackknife(self):
        sample = cohort()
        full = c.folds(sample, self.model)
        rows = [c.components(f) for f in full]
        weights = np.bincount(sample.groups)
        point = c.pool(rows, [1]*4)["effects"]
        by_person = c.pool(rows, weights)["effects"]
        overall = np.concatenate([np.mean((p.targets-p.mean)**2, axis=1) for p in full]).mean()
        expected = 1-np.average([r["calibrated"] for r in rows], weights=weights)/overall
        self.assertAlmostEqual(by_person["trainingMeanGain"], expected)
        self.assertNotAlmostEqual(by_person["trainingMeanGain"], point["trainingMeanGain"])
        self.assertNotAlmostEqual(point["trainingMeanGain"], np.mean([c.effects(r)["trainingMeanGain"] for r in rows]))
        with patch.object(c, "budget"):
            exclusions = c.delete_one(sample, self.model)
        self.assertEqual(list(map(len, exclusions)), list(weights))
        for h, group in enumerate(exclusions):
            j = np.flatnonzero(sample.groups == h)[-1]
            smaller = c.Cohort(*(np.delete(array, j, axis=0) for array in sample))
            direct = c.folds(smaller, self.model)
            loss, base = [], []
            for part in direct:
                n = len(part.targets)
                p = part.predictions
                mu = np.mean(p, axis=0)
                # Recompute without the conditional variance identity from the operator.
                a = n/(n-1)
                loss.append(np.mean((part.targets-part.mean-a*(p-mu))**2) +
                            a*(.25-1/(n-1))*np.mean((p-mu)**2))
                base.append(np.mean((part.targets-part.mean)**2))
            self.assertAlmostEqual(group[-1]["trainingMeanGain"], 1-np.mean(loss)/np.mean(base))
        uncertainty = c.intervals(point, exclusions)
        for key in c.STATISTICS:
            variance = 0.
            for group in exclusions:
                # Sum all squared pair differences divided by n to recover centered sum of squares.
                n = len(group)
                variance += (n-1)*sum((a[key]-b[key])**2 for a, b in combinations(group, 2))/(n*n)
            self.assertAlmostEqual(uncertainty[key]["se"], math.sqrt(variance))
            center = np.mean(uncertainty[key]["ci95"])
            self.assertAlmostEqual(center, point[key])
            self.assertAlmostEqual(uncertainty[key]["ci95"][1]-center, 1.959963984540054*math.sqrt(variance))

    def test_direction_requires_uncertainty_and_both_active_comparisons(self):
        flat = dict.fromkeys(c.STATISTICS, .1)
        estimates = c.intervals(flat, [[flat]*n for n in (9, 16, 21, 26)])
        for entry in estimates.values():
            self.assertEqual(entry, dict(se=0., ci95=[.1, .1]))
        self.assertEqual(c.hierarchy(flat, estimates)["primaryDirection"], "degenerate")
        point = {"calibratedMismatchReduction": .3}
        interval = dict(se=.03, ci95=[.05, .1])
        ci = dict(trainingMeanGain=interval, originalGain=interval)
        result = c.hierarchy(point, ci)
        self.assertTrue(result["advantage"])
        self.assertEqual(result["primaryDirection"], "lower-error")
        self.assertFalse(c.hierarchy({"calibratedMismatchReduction": 0.}, ci)["advantage"])
        for (lo, hi, se), expected in (((-.03, .1, .03), "uncertain"), ((0., .1, .03), "uncertain"),
                                       ((-.15, -.1, .03), "higher-error"), ((.3, .3, 0.), "degenerate")):
            changed = {**ci, "trainingMeanGain": dict(se=se, ci95=[lo, hi])}
            self.assertEqual(c.hierarchy(point, changed)["primaryDirection"], expected)
            self.assertFalse(c.hierarchy(point, changed)["advantage"])
            self.assertFalse(c.hierarchy(point, {**ci, "originalGain": changed["trainingMeanGain"]})["advantage"])
        for n in (0, 4, 5):
            with self.assertRaises(c.Stop):
                c.coverage(n)
        with self.assertRaises(c.Stop):
            c.delete_one(cohort((6, 9, 8, 9)), self.model)
        with self.assertRaises(c.Stop):
            c.nonnegative(-2e-12)
        with self.assertRaises(c.Stop):
            c.agree(np.inf, np.inf)
        self.assertEqual(c.nonnegative(-.5e-12), 0.)


if __name__ == "__main__":
    unittest.main()
