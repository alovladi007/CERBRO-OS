"""Numerical checks on generated aligned images and a pinned, nonparticipant scanner phantom."""
from pathlib import Path
import sys
import unittest

import nibabel as nib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import fmri_motion_qc as qc
from bids_neuro import mri_features
from verify_epi_phantom import verify


def image(data):
    img = nib.Nifti1Image(data, np.diag([2., 2., 3., 1.]))
    img.header.set_xyzt_units("mm", "sec")
    if data.ndim == 4:
        img.header.set_zooms((2., 2., 3., 1.5))
    return img


class MotionQC(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(324)
        self.motion = rng.normal(size=(100, 6)) * 0.01
        self.motion[:, 3:] *= .01
        self.t = np.arange(100, dtype=float)
        self.labels = np.array([0, 1, 1, 4, 4, 6], dtype=np.int16).reshape(3, 2, 1)
        self.t1 = image(np.arange(6, dtype=float).reshape(3, 2, 1))
        self.atlas = image(self.labels)
        self.data = rng.normal(size=(3, 2, 1, 100)) + self.t * 2
        self.bold = image(self.data)
        self.extra = np.cos(self.t)[:, None]
        self.policy = dict(radius_mm=50, fd_limit_mm=.5)

    def run_qc(self, **options):
        return qc.analyze(self.t1, self.bold, self.atlas, self.motion, **(self.policy | options))

    def test_scanner_phantom(self):
        report = verify()
        self.assertEqual(report["maskVoxels"], 7168)
        np.testing.assert_allclose(report["dvars"], [4.2040377989310445, 4.077768586082506], atol=1e-10, rtol=0)

    def test_rotation_translation_and_masked_signal(self):
        motion = np.zeros((4, 6))
        motion[1:, 0] = .5
        motion[1:, 4] = -.01
        motion[3, 2] = -.17
        np.testing.assert_allclose(qc.displacement(motion, 50), [1, 0, .17])
        self.data[0, 0, 0, 5] = 1e9  # outside the atlas
        self.data[1, 0, 0, 50] = 1e9
        result = self.run_qc(dvars_limit=50)
        np.testing.assert_array_equal(np.flatnonzero(~result["keep"]), [50, 51])
        self.assertEqual(result["qc"]["trSeconds"], 1.5)
        self.assertEqual(len(result["fdMm"]), 99)

    def test_same_features_on_uncensored_data(self):
        report = self.run_qc()
        self.assertEqual(report["retained"], 100)
        expected = mri_features(self.t1, self.bold, self.atlas, self.motion)
        # The preexisting implementation reads BOLD as float32.
        np.testing.assert_allclose(report["features"], expected, rtol=0, atol=5e-6)

    def test_censored_gaps_keep_original_time_and_ignore_rejected_samples(self):
        self.motion[10:68, 1] += 1
        self.motion[18:41, 5] += .04
        after = self.run_qc(extra_confounds=self.extra, discard=3)
        removed = [0, 1, 2, 10, 18, 41, 68]
        np.testing.assert_array_equal(np.flatnonzero(~after["keep"]), removed)
        self.assertEqual(after["residualDf"], 84)
        self.data[..., removed] += 1e8
        changed = self.run_qc(extra_confounds=self.extra, discard=3)
        np.testing.assert_array_equal(after["features"], changed["features"])
        # Estimate via SVD pseudoinverse, using the actual elapsed seconds on retained rows.
        x = np.column_stack([np.ones(100), self.t*1.5, self.motion, self.extra])[after["keep"]]
        values = np.stack([self.data[self.labels == i].mean(0) for i in (1, 4, 6)]).T[after["keep"]]
        r = (np.eye(len(x)) - x @ np.linalg.pinv(x)) @ values
        r /= np.linalg.norm(r, axis=0)
        ref = np.r_[[1.5, 3.5, 5], (r.T @ r)[np.triu_indices(3, 1)]]
        np.testing.assert_allclose(after["features"], ref, rtol=0, atol=1e-10)

    def test_geometry_and_signal_rejections(self):
        self.bold.set_qform(np.eye(4), code=1)
        with self.assertRaisesRegex(ValueError, "transforms"):
            self.run_qc()
        self.bold = image(self.data)
        self.bold.header.set_xyzt_units("mm", "msec")
        with self.assertRaisesRegex(ValueError, "TR"):
            self.run_qc()
        self.bold = image(self.data)
        self.atlas = image(self.labels * .5)
        with self.assertRaisesRegex(ValueError, "integral"):
            self.run_qc()
        self.atlas = image(self.labels)
        self.data[..., 34] = np.nan
        with self.assertRaisesRegex(ValueError, "Nonfinite"):
            self.run_qc()

    def test_refuse_invalid_design_and_insufficient_data(self):
        for kwargs in (dict(fd_limit_mm=1e-8), dict(discard=71), dict(dvars_limit=np.nan),
                       dict(radius_mm=True), dict(extra_confounds=self.motion),
                       dict(extra_confounds=self.extra[:-1])):
            with self.subTest(options=list(kwargs)), self.assertRaises(ValueError):
                self.run_qc(**kwargs)
        self.motion = self.motion[:-1]
        with self.assertRaisesRegex(ValueError, "Frame mismatch"):
            self.run_qc()
