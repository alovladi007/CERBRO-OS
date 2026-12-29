"""Generated controls for matched temporal QC and the optional fixed water phantom replay."""
import hashlib
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[key] = "1"

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import fmri_stability as qc

FILE = ROOT/"docs"/"EPI-STABILITY-RESULTS.json"


def fixture(seed=872, n=100, size=6):
    data = np.random.default_rng(seed).normal(2000., 3., (size, size, size, n))
    image = nib.Nifti1Image(data, np.eye(4))
    image.header.set_xyzt_units("mm", "sec")
    image.header.set_zooms([1, 1, 1, 3])
    metadata = {"SliceTiming": [3*j/size for j in range(size)], "SliceEncodingDirection": "k", "RepetitionTime": 3.}
    return image, np.ones(data.shape[:3], bool), metadata, np.ones(n, bool)


def analyze(image, mask, meta, keep, **extra):
    return qc.analyze(image, mask, meta, reference_seconds=1.5, keep=keep, **extra)


class Stability(unittest.TestCase):
    def test_impulse_ensemble_recovers_exact_white_noise_calibration(self):
        # Rotate the complete impulse basis to keep each voxel nonconstant after censoring.
        image, mask, meta, keep = fixture(n=100, size=10)
        mask[:] = False
        mask[:, :, 0] = True
        basis = np.linalg.qr(np.random.default_rng(167).normal(size=(100, 100)))[0]
        image.dataobj[:, :, 0] = 1000.+basis.reshape(10, 10, 100)
        keep[[2, 60]] = False
        result = analyze(image, mask, meta, keep)
        row = result["primary"]
        self.assertAlmostEqual(row["varianceChangePct"], row["modeledChangePct"], places=9)
        self.assertEqual(row["slices"], 1)
        self.assertEqual(row["voxels"], 100)
        self.assertEqual(row["absoluteShiftBands"]["underOneSixth"]["status"], "empty")

    def test_finite_support_gain_against_closed_form_half_shift_and_gap(self):
        keep = np.ones(81, bool)
        keep[40] = False
        indices = np.r_[2:38, 43:79]
        h = qc._independent(indices, keep, .5)
        self.assertTrue(np.all(h[:, 40] == 0))
        expected = np.zeros_like(h)
        for i, k in enumerate(indices):
            expected[i, k-1:k+3] = np.array([-1., 9., 9., -1.])/16
        np.testing.assert_allclose(h, expected, atol=1e-14)
        gain, moment = qc._model(h, expected, qc._trend(indices), {})
        model = np.vander(indices/80., N=3)
        p = np.eye(len(indices))-model@np.linalg.inv(model.T@model)@model.T
        b = p@expected@expected.T@p
        self.assertAlmostEqual(gain, np.trace(b)/(len(indices)-3), places=11)
        self.assertAlmostEqual(moment, np.trace(b)**2/np.trace(b@b), places=10)
        self.assertLess(moment, len(indices)-3)
        self.assertGreater(abs(gain-164/256), 1e-4)
        for bad in [np.array([0]), np.array([79]), np.array([39])]:
            with self.assertRaisesRegex(ValueError, "Unsupported temporal source"):
                qc._independent(bad, keep, .5)

    def test_identity_recovery_and_quadratic_drift(self):
        image, mask, meta, keep = fixture()
        meta["SliceTiming"] = [1.5]*6
        first = analyze(image, mask, meta, keep)
        self.assertEqual(first["primary"]["varianceChangePct"], 0.)
        self.assertEqual(first["primary"]["targets"], 100)
        self.assertEqual(first["primary"]["residualDf"], 97)
        self.assertTrue(first["identityExact"])
        np.testing.assert_allclose(first["primary"]["momentRatioRange"], [97, 97], atol=1e-10)
        t = np.arange(len(keep))
        image.dataobj[:] += 20.+.4*t-.003*t**2
        after = analyze(image, mask, meta, keep)
        np.testing.assert_allclose(first["primary"]["pooledStd"], after["primary"]["pooledStd"], atol=1e-10)
        self.assertNotEqual(first["primary"]["medianSignalToFluctuation"],
                            after["primary"]["medianSignalToFluctuation"])

    def test_complete_windows_and_no_interpolation_through_rejected_source(self):
        image, mask, meta, keep = fixture()
        keep[:4] = False
        keep[55] = False
        first = analyze(image, mask, meta, keep)
        self.assertEqual(first["primary"]["targets"], 87)
        self.assertEqual(first["adjacentPairs"], 85)
        self.assertEqual([w["targets"] for w in first["halves"]], [43, 44])
        self.assertEqual(first["checkedTargetVoxels"], 87*216)
        image.dataobj[..., ~keep] = np.nan
        self.assertEqual(first, analyze(image, mask, meta, keep))
        self.assertLess(first["maximumAbsoluteError"]["timedIntensity"], 1e-7)
        self.assertLess(first["maximumAbsoluteError"]["residual"], 1e-7)
        self.assertAlmostEqual(first["identity"]["varianceChangePct"], 0.)
        groups = first["primary"]["absoluteShiftBands"]
        self.assertEqual([groups[k]["slices"] for k in qc.BANDS], [1, 2, 3])
        self.assertEqual(sum(v["voxels"] for v in groups.values()), 216)
        self.assertNotIn("indices", json.dumps(first))

    def test_reversing_index_axis_with_voxels_and_metadata_preserves_statistics(self):
        image, mask, meta, keep = fixture()
        mask[:, 2:, 0] = False
        first = analyze(image, mask, meta, keep)
        image.dataobj[:] = image.dataobj[..., ::-1, :].copy()
        meta["SliceEncodingDirection"] = "k-"
        second = analyze(image, mask[..., ::-1], meta, keep)
        for key in ("varianceChangePct", "modeledChangePct", "medianPairedRatioChangePct"):
            self.assertAlmostEqual(first["primary"][key], second["primary"][key], places=10)

    def test_all_voxel_controls_detect_one_altered_value_and_dvars_mismatch(self):
        image, mask, meta, keep = fixture()
        with self.assertRaisesRegex(ValueError, "dvars"):
            analyze(image, mask, meta, keep, expected_dvars=[0., 0.])
        original = qc.timing.corrected_frames

        def altered(*args):
            for j, (index, frame, native) in enumerate(original(*args)):
                if j == 1:
                    frame[-1, -1, -1] += .003
                yield index, frame, native

        with patch.object(qc.timing, "corrected_frames", altered):
            with self.assertRaisesRegex(ValueError, "timedIntensity"):
                analyze(image, mask, meta, keep)

    def test_reject_bad_data_and_insufficient_support(self):
        image, mask, meta, keep = fixture()
        for args in [(image, mask, meta, np.zeros_like(keep)), (image, mask, meta, keep.astype(int)),
                     (image, ~mask, meta, keep), (image, mask.astype(int), meta, keep),
                     (image, mask, dict(meta, SliceEncodingDirection=None), keep),
                     (image, mask, dict(meta, RepetitionTime=1.), keep)]:
            with self.assertRaises(ValueError):
                analyze(*args)
        with self.assertRaisesRegex(ValueError, "half"):
            qc.analyze(image, mask, meta, keep=keep, reference_seconds=2.)
        for invalid in (np.nan, 0., 1000.):
            image.dataobj[0, 0, 0, :] = invalid
            with self.assertRaises(ValueError):
                analyze(image, mask, meta, keep)
        image.dataobj[0, 0, 0, :] = np.arange(100)*-1.
        with self.assertRaises(ValueError):
            analyze(image, mask, meta, keep)

    def test_gaussian_white_noise_is_consistent_with_the_model(self):
        image, mask, meta, keep = fixture(size=12)
        result = analyze(image, mask, meta, keep)
        self.assertLess(abs(result["primary"]["observedMinusModeledPp"]), 1.5)
        self.assertLess(result["primary"]["varianceChangePct"], -5)
        self.assertGreater(result["primary"]["medianPairedRatioChangePct"], 0)

    def test_short_interpolation_stream_cannot_leave_unchecked_targets(self):
        image, mask, meta, keep = fixture()
        original = qc.timing.corrected_frames

        def truncated(*args):
            yield next(original(*args))
        with patch.object(qc.timing, "corrected_frames", truncated):
            with self.assertRaises(ValueError):
                analyze(image, mask, meta, keep)


class Frozen(unittest.TestCase):
    def test_pinned_methods_match_previous_source(self):
        import epi_stability as study
        previous, methods = study.provenance()
        report = json.loads(FILE.read_bytes())
        self.assertEqual(report["sha256"], methods)
        self.assertEqual(report["protocolCommit"], study.PLAN)
        self.assertEqual(report["previousStudyCommit"], study.PREVIOUS)
        self.assertEqual(report["support"]["acquisitions"], 1)
        self.assertEqual(report["support"]["participants"], 0)
        self.assertEqual(report["support"]["additionalAcquisitions"], 0)
        self.assertEqual(report["support"]["mask"], previous["mask"])
        self.assertEqual(report["source"]["files"], previous["files"])
        for name, digest in methods.items():
            self.assertEqual(hashlib.sha256((ROOT/name).read_bytes()).hexdigest(), digest)
        measurements = report["measurements"]
        self.assertTrue(measurements["nativeExact"] and measurements["identityExact"])
        self.assertEqual(measurements["attrition"], previous["nativeOrders"]["k"]["attrition"])
        np.testing.assert_allclose(measurements["dvars"], previous["nativeOrders"]["k"]["meanDvarsUnshiftedAndTimed"],
                                   atol=1e-7, rtol=0)
        self.assertEqual(measurements["checkedTargetVoxels"], 13575*142)
        self.assertEqual(measurements["adjacentPairs"], 141)
        for name, limit in (("gain", 1e-8), ("momentRatio", 1e-8), ("dvars", 1e-7),
                            ("residual", 1e-7), ("timedIntensity", 1e-7)):
            self.assertLess(measurements["maximumAbsoluteError"][name], limit)

    def test_coherent_aggregation_and_article_numbers(self):
        report = json.loads(FILE.read_bytes())
        article = FILE.with_suffix(".md").read_text().replace("−", "-")
        self.assertIn(report["protocolCommit"], article)
        m = report["measurements"]
        primary = m["primary"]
        self.assertEqual(primary["targets"], sum(h["targets"] for h in m["halves"]))
        groups = list(primary["absoluteShiftBands"].values())
        self.assertEqual(sum(b["voxels"] for b in groups), primary["voxels"])
        self.assertEqual(sum(b["slices"] for b in groups), primary["slices"])
        for index in (0, 1):
            variance = sum(b["voxels"]*b["pooledStd"][index]**2 for b in groups)/primary["voxels"]
            self.assertAlmostEqual(variance, primary["pooledStd"][index]**2, places=10)
        weighted = sum(b["voxels"]*b["pooledStd"][0]**2*b["modeledChangePct"] for b in groups)
        self.assertAlmostEqual(weighted/(primary["voxels"]*primary["pooledStd"][0]**2),
                               primary["modeledChangePct"], places=10)
        for row in [primary, *groups, *m["halves"]]:
            native, timed = row["pooledStd"]
            self.assertEqual(row["residualDf"], row["targets"]-3)
            self.assertAlmostEqual(row["varianceChangePct"], 100*((timed/native)**2-1), places=10)
            self.assertAlmostEqual(row["observedMinusModeledPp"], row["varianceChangePct"]-row["modeledChangePct"])
            self.assertLessEqual(row["momentRatioRange"][1], row["residualDf"]+1e-8)
            fields = ["varianceChangePct", "modeledChangePct", "observedMinusModeledPp", "medianPairedRatioChangePct"]
            entry = " | ".join(f"{row[name]:+.5f}"+("" if name.endswith("Pp") else "%") for name in fields)
            self.assertIn(entry, article)
        self.assertEqual(m["identity"]["varianceChangePct"], 0.)
        self.assertEqual(m["identity"]["gainRange"], [1., 1.])
        self.assertEqual(m["identity"]["momentRatioRange"], [139., 139.])

    @unittest.skipUnless(os.environ.get("CEREBRO_EPI_WATER_CACHE"), "optional private phantom replay")
    def test_verified_release_replay(self):
        import epi_stability as study
        result = study.run(Path(os.environ["CEREBRO_EPI_WATER_CACHE"]))
        self.assertEqual(study.render(result).encode(), FILE.read_bytes())


if __name__ == "__main__":
    unittest.main()
