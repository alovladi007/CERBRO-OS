"""Generated physical map controls, source checks and an explicit opt-in private replay."""
from contextlib import redirect_stdout
import gzip
from hashlib import sha256
from io import BytesIO, StringIO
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
from scipy.ndimage import gaussian_filter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import epi_motion_recovery as audit

AGGREGATE = ROOT/"docs/EPI-MOTION-RECOVERY-RESULTS.json"
RESULT_SHA = "6d3eafa635da7e8ccd5f6d0e3c481cd8b2b00ac49bc843f75ec1b4de2d9f66c1"


def generated():
    affine = np.array([[0., -2., 0., 5.], [1.5, 0., 0., -6.], [0., 0., -2.5, 11.], [0., 0., 0., 1.]])
    frame = 500+gaussian_filter(np.random.default_rng(123).normal(size=(16, 17, 18)), .85)*100
    header = nib.Nifti1Image(frame[..., None], affine).header
    header.set_xyzt_units("mm", "sec")
    header.set_zooms((1.5, 2, 2.5, 3))
    fit = np.zeros_like(frame, dtype=bool)
    fit[2:-2, 2:-2, 2:-2] = True
    measurement = np.zeros_like(fit)
    measurement[3:-3, 3:-3, 3:-3] = True
    return frame, affine, header, fit, measurement


def mock_result(params, fit, affine, final=1.):
    return dict(motion=np.stack((np.zeros(6), params)), centerMm=audit.center_mm(fit.shape, affine),
                reference=0, correlations=np.array([[1., 1.], [.9, final]]), fitVoxels=2048, xyz=np.argwhere(fit))


def integer_series(scale=1., extra=b""):
    """Make a tiny compressed synthetic acquisition. A single known voxel marks frame four."""
    header = nib.Nifti1Header()
    header.set_data_shape((64, 64, 24, 150))
    header.set_data_dtype(np.int16)
    affine = np.diag([5., 5., 5., 1.])
    header.set_sform(affine, code=1)
    header.set_qform(affine, code=1)
    header.set_zooms((5., 5., 5., 3.))
    header.set_xyzt_units("mm", "sec")
    header["vox_offset"] = 352
    header.set_slope_inter(scale, 0.)
    encoded = BytesIO()
    with gzip.GzipFile(fileobj=encoded, mode="wb", compresslevel=1) as stream:
        stream.write(header.binaryblock+bytes(4))
        empty = np.zeros((64, 64, 24), np.int16)
        for k in range(150):
            empty[4, 6, 8] = -137 if k == 4 else 0
            stream.write(empty.tobytes(order="F"))
        stream.write(extra)
    return encoded.getvalue()


class RecoveryTests(unittest.TestCase):
    def test_fixed_command_grid(self):
        self.assertEqual(len(set(audit.COMMANDS)), 24)
        for k, command in enumerate(audit.COMMANDS):
            self.assertEqual(command.index, k//4)
            self.assertEqual(command.level, ("low", "high")[k//2 % 2])
            self.assertEqual(command.value, ((-.25, .25, -1., 1.) if k < 12 else (-.005, .005, -.02, .02))[k % 4])
            self.assertEqual(np.count_nonzero(command.parameters()), 1)

    def test_published_commitments_and_changed_method(self):
        previous, methods = audit.provenance()
        self.assertEqual(previous["nativeQc"]["voxels"], 13575)
        self.assertEqual(methods["scripts/epi_motion_recovery.py"], sha256(audit.HERE.read_bytes()).hexdigest())
        with patch.dict(audit.PINS, {"scripts/fmri_realign.py": "0"*64}), self.assertRaises(audit.Blocked):
            audit.provenance()
        with patch.dict(os.environ, {"OMP_NUM_THREADS": "2"}), self.assertRaises(audit.Blocked):
            audit.versions()
        with patch.object(audit.resource, "getrusage") as limits, self.assertRaises(audit.Blocked):
            limits.return_value.ru_maxrss = audit.MAX_BYTES//1024+1
            audit.memory()

    def test_stream_one_frame_and_detect_integrity_geometry_or_scaling_loss(self):
        previous, _ = audit.provenance()
        metadata = dict(RepetitionTime=3., MagneticFieldStrength=3.)
        raw = integer_series()
        with patch.object(nib.Nifti1Image, "get_fdata", side_effect=AssertionError):
            frame, affine, header = audit.read_frame(raw, metadata, previous["geometry"])
        self.assertEqual(frame[4, 6, 8], -137)
        self.assertEqual(np.count_nonzero(frame), 1)
        self.assertEqual(frame.dtype, np.float64)
        np.testing.assert_array_equal(affine, np.diag([5., 5., 5., 1.]))
        self.assertEqual(header.get_zooms(), (5., 5., 5., 3.))
        with self.assertRaises((gzip.BadGzipFile, EOFError)):
            audit.read_frame(raw[:-1], metadata, previous["geometry"])
        for invalid in (integer_series(scale=2.), integer_series(extra=b"x")):
            with self.assertRaises(ValueError):
                audit.read_frame(invalid, metadata, previous["geometry"])
        with self.assertRaises(ValueError):
            audit.read_frame(raw, dict(metadata, RepetitionTime=2), previous["geometry"])

    def test_integer_world_shifts_are_finite_supported_signed_and_axis_sensitive(self):
        frame, affine, *_ = generated()
        for axis, distance, index, sign in ((0, 2., 1, -1), (1, 1.5, 0, 1), (2, 2.5, 2, -1)):
            for direction in (-1, 1):
                result = audit.challenge(frame, affine, audit.Command(axis, "integer", distance*direction), {})
                target, source = np.moveaxis(result, index, 0), np.moveaxis(frame, index, 0)
                if sign*direction > 0:
                    np.testing.assert_array_equal(target[0], 0)
                    np.testing.assert_array_equal(target[1:], source[:-1])
                else:
                    np.testing.assert_array_equal(target[-1], 0)
                    np.testing.assert_array_equal(target[:-1], source[1:])
        self.assertEqual(audit.challenge(frame, affine, audit.SHAM, {}).tobytes(), frame.tobytes())

    def test_signed_rotations_against_analytic_world_ramp_and_closed_box(self):
        frame, affine, *_ = generated()
        center = audit.center_mm(frame.shape, affine)
        world = nib.affines.apply_affine(affine, np.moveaxis(np.indices(frame.shape), 0, -1))
        x, y = world[..., 0], world[..., 1]
        for theta in (-.02, .02):
            image = audit.challenge(x, affine, audit.Command(5, "high", theta), {})
            expected = center[0]+np.cos(theta)*(x-center[0])+np.sin(theta)*(y-center[1])
            inner = np.s_[1:-1, 1:-1, :]
            np.testing.assert_allclose(image[inner], expected[inner], rtol=0, atol=1e-12)
        points = np.array([[-1e-6, 0, 0], [0, 0, 0], [15, 16, 17], [15, 16, 17.000001]])
        np.testing.assert_array_equal(audit.corners(frame, points), [0., frame[0, 0, 0], frame[-1, -1, -1], 0.])
        np.testing.assert_array_equal(audit.snapped(np.array([1e-9, 2e-8])), [0., 2e-8])

    def test_challenge_rejects_bad_interpolation_and_bad_inverse(self):
        frame, affine, *_ = generated()
        direct = audit.corners
        with patch.object(audit, "corners", side_effect=lambda f, q: direct(f, q)+2e-6), \
                self.assertRaisesRegex(audit.Blocked, "trilinear"):
            audit.challenge(frame, affine, audit.COMMANDS[1], {})
        with patch.object(audit, "axes", return_value=np.eye(3)), self.assertRaisesRegex(audit.Blocked, "inverse"):
            audit.challenge(frame, affine, audit.COMMANDS[-1], {})
        real_sampler = audit.map_coordinates
        with patch.object(audit, "map_coordinates", side_effect=lambda *a, **kw: real_sampler(*a, **kw)+1e-9), \
                self.assertRaisesRegex(audit.Blocked, "Sham changed"):
            audit.challenge(frame, affine, audit.SHAM, {})

    def test_generated_complete_fit_and_portable_summary(self):
        frame, affine, header, fit, measurement = generated()
        results = audit.evaluate(frame, affine, header, fit, measurement)
        self.assertEqual(results["primary"]["total"], 24)
        self.assertGreater(results["primary"]["improved"], 0)
        self.assertEqual(results["sham"]["fdMm"], 0.)
        self.assertTrue(results["sham"]["imageBitwiseEqual"])
        self.assertEqual(len(results["signPairs"]), 12)
        for row in results["cases"]:
            if row["kind"] == "translation":
                self.assertAlmostEqual(row["baselineRmsMm"], abs(row["command"]))
                self.assertEqual(row["status"], "improved")
                self.assertGreater(row["command"]*row["fit"]["signedEstimate"], 0.)
            if row["fit"] is not None:
                self.assertTrue(all(type(v) in (str, float, bool) for v in row["fit"].values()))
        for level, groups in results["byLevelAndKind"].items():
            self.assertEqual(sum(results["fdByLevel"][level].values()), 12)
            for counts in groups.values():
                self.assertEqual(sum(counts.values()), 6)
        self.assertEqual(results["maskSha256"]["fit"], sha256(fit.astype("uint8").tobytes()).hexdigest())
        self.assertEqual(results, json.loads(json.dumps(results, allow_nan=False)))
        self.assertTrue(all(value < 1e-7 for value in results["maxErrors"].values()))


    def test_ties_and_fd_boundaries(self):
        self.assertEqual(audit.classify(audit.TIE), "tied")
        self.assertEqual(audit.classify(-audit.TIE), "tied")
        self.assertEqual(audit.classify(float(np.nextafter(audit.TIE, np.inf))), "improved")
        self.assertEqual(audit.classify(float(np.nextafter(-audit.TIE, -np.inf))), "worse")
        with self.assertRaises(audit.Blocked):
            audit.classify(float("nan"))
        frame, affine, header, fit, measurement = generated()
        for magnitude, above in ((.4999999, False), (.5, False), (.5000001, True)):
            p = np.array([magnitude, 0., 0., 0., 0., 0.])
            for cmd in (audit.COMMANDS[1], audit.COMMANDS[3]):
                with patch.object(audit.rigid, "estimate_motion", return_value=mock_result(p, fit, affine)):
                    row = audit.score(frame, affine, header, fit, np.argwhere(measurement), cmd, {})
                self.assertIs(row["fit"]["aboveLimit"], above)
                self.assertEqual(row["fit"]["fdDecision"] == "correct", above == (cmd.level == "high"))
        with patch.object(audit.qc, "displacement", return_value=[1.]), self.assertRaisesRegex(audit.Blocked, "fdMm"):
            audit.displacement(np.zeros(6), {})

    def test_centroid_covariance_and_cross_axis_estimate(self):
        frame, affine, header, fit, measurement = generated()
        # Make the support deliberately off-center and rotate around all axes at once.
        measurement[:7] = False
        points = np.argwhere(measurement)
        p = np.array([.1, -.1, .3, -.012, .019, -.02])
        cmd = audit.COMMANDS[-1]
        with patch.object(audit.rigid, "estimate_motion", return_value=mock_result(p, fit, affine)):
            row = audit.score(frame, affine, header, fit, points, cmd, {})
            self.assertEqual(row["status"], "worse")
            self.assertEqual(row["fit"]["signedEstimate"], -.02)
            self.assertAlmostEqual(row["fit"]["offAxisFdMm"], .5+50*(.012+.019))
            self.assertAlmostEqual(row["fit"]["fdMm"], .5+50*(.012+.019+.02))
            with patch.object(audit.rigid, "_pull", return_value=np.eye(4)), \
                    self.assertRaisesRegex(audit.Blocked, "fittedMapMm"):
                audit.score(frame, affine, header, fit, points, cmd, {})

    def test_known_field_loss_blocks_but_estimated_loss_counts_as_refusal(self):
        frame, affine, header, fit, measurement = generated()
        # Field boundary at native i=0, with increasing i along world +Y.
        fit[0, 4, 4] = measurement[0, 4, 4] = True
        points = np.argwhere(measurement)
        with self.assertRaisesRegex(audit.Blocked, "Known map outside field"):
            audit.score(frame, affine, header, fit, points, audit.COMMANDS[4], {})
        p = np.array([0., -.25, 0., 0., 0., 0.])
        with patch.object(audit.rigid, "estimate_motion", return_value=mock_result(p, fit, affine)):
            row = audit.score(frame, affine, header, fit, points, audit.COMMANDS[5], {})
        self.assertEqual(row["status"], "refused")
        self.assertEqual(row["reason"], "measurement-field-loss")
        self.assertIsNone(row["fit"])
        self.assertAlmostEqual(row["baselineRmsMm"], .25)
        # A tiny fit outside the exact index box remains inside the frozen tolerance.
        p[1] = -1e-7
        with patch.object(audit.rigid, "estimate_motion", return_value=mock_result(p, fit, affine)):
            row = audit.score(frame, affine, header, fit, points, audit.COMMANDS[5], {})
        self.assertIsNone(row["reason"])
        incomplete = mock_result(np.zeros(6), fit, affine)
        incomplete["xyz"] = incomplete["xyz"][1:]
        with patch.object(audit.rigid, "estimate_motion", return_value=incomplete), \
                self.assertRaisesRegex(audit.Blocked, "coverage"):
            audit.score(frame, affine, header, fit, points, audit.COMMANDS[5], {})

    def test_all_refused_preserves_truth_and_denominators(self):
        frame, affine, header, fit, measurement = generated()
        failure = [ValueError(reason) for reason in audit.REFUSALS]
        with patch.object(audit.rigid, "estimate_motion",
                          side_effect=[mock_result(np.zeros(6), fit, affine)]+failure*6):
            result = audit.evaluate(frame, affine, header, fit, measurement)
        self.assertEqual(result["primary"], dict(improved=0, total=24, fraction=0.))
        self.assertEqual(result["counts"]["refused"], 24)
        self.assertEqual(result["refusalReasons"], {v: 6 for v in audit.REFUSALS.values()})
        self.assertEqual([c["unavailable"] for c in result["fdByLevel"].values()], [12, 12])
        self.assertTrue(all(r["absoluteSum"] is None for r in result["signPairs"]))
        for row in result["cases"]:
            self.assertIsNone(row["fit"])
            self.assertGreater(row["baselineRmsMm"], 0.)
            self.assertEqual(row["truthFdMm"], .25 if row["level"] == "low" else 1.)
        with self.assertRaises(audit.Blocked):
            audit.summarize(result["cases"][::-1])
        with self.assertRaises(audit.Blocked):
            audit.summarize(result["cases"][:-1])

    def test_sign_pairs_and_independent_fd_classification(self):
        frame, affine, header, fit, measurement = generated()
        cases = []
        for i, cmd in enumerate(audit.COMMANDS):
            estimate = cmd.parameters()*(1 if i % 2 == 0 else .5)
            fit_response = mock_result(estimate, fit, affine)
            if i == 0:
                fit_response = ValueError("Poor motion fit")
            with patch.object(audit.rigid, "estimate_motion", side_effect=[fit_response]):
                cases.append(audit.score(frame, affine, header, fit, np.argwhere(measurement), cmd, {}))
        summary = audit.summarize(cases)
        self.assertEqual(summary["primary"]["improved"], 23)
        self.assertEqual(summary["fdByLevel"]["low"], dict(correct=11, incorrect=0, unavailable=1))
        self.assertEqual(summary["fdByLevel"]["high"], dict(correct=6, incorrect=6, unavailable=0))
        self.assertIsNone(summary["signPairs"][0]["absoluteSum"])
        self.assertEqual(summary["signPairs"][1]["absoluteSum"], .5)
        self.assertEqual(summary["signPairs"][-1]["absoluteSum"], .01)
        self.assertEqual(summary["signPairs"][-1]["unit"], "rad")

    def test_sham_and_unknown_failure_stop_before_any_nonzero_case(self):
        frame, affine, header, fit, measurement = generated()
        for failure in (ValueError("Insufficient spatial contrast"), ValueError("Unexpected issue"),
                        mock_result(np.array([.1, 0., 0., 0., 0., 0.]), fit, affine),
                        mock_result(np.zeros(6), fit, affine, final=.9999),
                        mock_result(np.full(6, np.nan), fit, affine)):
            with patch.object(audit.rigid, "estimate_motion", side_effect=[failure]) as estimator, \
                    self.assertRaises(audit.Blocked):
                audit.evaluate(frame, affine, header, fit, measurement)
            self.assertEqual(estimator.call_count, 1)
        with patch.object(audit.rigid, "estimate_motion", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            audit.evaluate(frame, affine, header, fit, measurement)

    def test_masks_cannot_change(self):
        frame, affine, header, fit, measurement = generated()
        invalid = measurement.copy()
        invalid[0, 0, 0] = True
        with self.assertRaises(audit.Blocked):
            audit.commitments(fit, invalid)

        def modify(*args):
            fit[2, 2, 2] = False
            return dict(fit=dict(rmsMm=0., fdMm=0., finalCorrelation=1.))

        with patch.object(audit, "score", side_effect=modify), self.assertRaisesRegex(audit.Blocked, "Mask changed"):
            audit.evaluate(frame, affine, header, fit, measurement)

    def test_release_stops_on_source_or_script_drift_and_redacts_local_errors(self):
        # Only synthetic bytes cross this boundary. The full physical checks are exercised separately.
        frame, affine, header, fit, measurement = generated()
        label = measurement.astype(int)
        mask = dict(fitMaskVoxels=int(fit.sum()), sectorVoxels=[int(label.sum())])
        fake = dict(geometry={}, mask=mask, nativeQc=dict(voxels=int(label.sum())))
        first = (fake, {"method": "A"})
        with patch.object(audit, "read_frame", return_value=(frame, affine, header)), \
                patch.object(audit, "memory"), patch.object(audit, "versions", return_value={}), \
                patch.object(audit.original, "masks", return_value=(fit, label, mask)), \
                patch.object(audit, "evaluate", return_value={}):
            with patch.object(audit, "provenance", side_effect=[first, (fake, {"method": "B"})]), \
                    patch.object(audit, "verified_source", return_value=({}, b"")) as source, \
                    self.assertRaisesRegex(audit.Blocked, "changed"):
                audit.run(Path("generated"))
            self.assertEqual(source.call_count, 2)
            with patch.object(audit, "provenance", return_value=first), \
                    patch.object(audit, "verified_source", side_effect=[({}, b""), OSError("/private/cache")]), \
                    redirect_stdout(StringIO()) as output, self.assertRaises(SystemExit) as failure:
                audit.main(["generated"])
            self.assertEqual(output.getvalue(), "")
            self.assertNotIn("private/cache", str(failure.exception))

    def test_published_report_bytes_and_recomputed_counts(self):
        raw = AGGREGATE.read_bytes()
        self.assertEqual(sha256(raw).hexdigest(), RESULT_SHA)
        report = json.loads(raw)
        earlier, methods = audit.provenance()
        self.assertEqual(report["methodSha256"], methods)
        self.assertEqual(report["files"], earlier["files"])
        self.assertEqual(report["protocolCommit"], audit.PLAN)
        self.assertEqual(report["mask"]["measurementVoxels"], earlier["nativeQc"]["voxels"])
        for key, value in audit.summarize(report["cases"]).items():
            self.assertEqual(report[key], value)
        self.assertEqual(report["primary"], dict(improved=24, total=24, fraction=1.))
        self.assertEqual(report["sham"]["rmsMm"], 0.)
        self.assertEqual(report["sham"]["fdMm"], 0.)

    @unittest.skipUnless(os.environ.get("CEREBRO_EPI_WATER_CACHE"), "optional private phantom replay")
    def test_private_motion_replay(self):
        result = audit.run(Path(os.environ["CEREBRO_EPI_WATER_CACHE"]))
        raw = (json.dumps(result, sort_keys=True, allow_nan=False, indent=2)+"\n").encode()
        self.assertEqual(sha256(raw).hexdigest(), RESULT_SHA)
        self.assertEqual(sha256(AGGREGATE.read_bytes()).hexdigest(), RESULT_SHA)


if __name__ == "__main__":
    unittest.main()
