"""Numerical and privacy regression tests for offline realignment and streaming analysis."""
import datetime as dt
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import fmri_realign as rigid
import fmri_run
from verify_fmri_realign import verify
from verify_fmri_capacity import generate, image


class RealignmentTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        inputs, self.params, self.policy = generate(self.root)
        self.images = {k: nib.load(self.root/v["name"]) for k, v in inputs.items()}
        self.manifest = self.root/"reviewed.json"
        today = dt.date.today().isoformat()
        self.spec = dict(schema=rigid.METHOD, inputs=inputs, analysis=self.policy,
                         review=dict(reviewedOn=today, expiresOn=today, processingCleared=True,
                                     purpose="local-research", landmarksIndependent=True,
                                     reviewer="fixture-only", sourceReviewSha256="a"*64))

    def run_private(self):
        self.manifest.write_text(json.dumps(self.spec))
        return fmri_run.run(self.manifest, fmri_run.digest(self.manifest), "result.json")

    def test_end_to_end_oblique_motion_and_landmarks(self):
        # Block any attempt to materialize the whole 4-D proxy.
        original = nib.arrayproxy.ArrayProxy.__array__

        def only_3d(proxy, *args, **kwargs):
            if len(proxy.shape) == 4:
                raise AssertionError("Materialized 4-D proxy")
            return original(proxy, *args, **kwargs)

        with patch.object(nib.arrayproxy.ArrayProxy, "__array__", only_3d):
            target = self.run_private()
        self.assertEqual(target.stat().st_mode & 0o777, 0o600)
        raw = target.read_text()
        self.assertNotIn(str(self.root), raw)
        self.assertNotIn("fixture-only", raw)
        report = json.loads(raw)
        self.assertEqual(report["protocolSha256"], fmri_run.digest(self.manifest))
        self.assertEqual(report["residualDf"], 24)
        self.assertEqual(report["retained"], 32)
        self.assertEqual(report["labels"], [1, 4])
        self.assertEqual(report["commonVoxels"], report["mappedVoxels"])
        self.assertEqual(len(report["qc"]["dvars"]), 31)
        self.assertEqual(len(report["features"]), 3)
        self.assertLessEqual(abs(report["features"][2]), 1)
        np.testing.assert_allclose(np.array(report["t1ToBoldMm"])[:3, 3], [7, -4, 3], atol=1e-10)
        delta = np.abs(report["registration"]["motion"] - self.params)
        self.assertLess(delta[:, :3].max(), .05)
        self.assertLess(delta[:, 3:].max(), .004)
        corr = np.array(report["registration"]["correlations"])
        self.assertGreater(corr[:, 1].mean(), .999)
        self.assertGreater(corr[:, 1].mean() - corr[:, 0].mean(), .02)
        with self.assertRaisesRegex(ValueError, "already exists"):
            self.run_private()
        self.assertEqual(raw, target.read_text())

    def test_spm12_reference_and_real_scanner_phantom(self):
        report = verify()
        self.assertEqual(report["spm12"]["inField"], 916)
        self.assertEqual(report["phantom"]["commonVoxels"], 16128)
        self.assertLess(report["injectedShifts"]["maxTranslationErrorMm"], 1e-5)

    def test_disjoint_landmark_check_and_reflection(self):
        def register(fit, check):
            return rigid.register_landmarks(self.images["t1"], self.images["bold"], fit, check, .02)
        fit = np.array(self.policy["fit"])
        check = np.array(self.policy["check"])
        check[0, 1, 0] += .1
        with self.assertRaisesRegex(ValueError, "error exceeds"):
            register(fit, check)
        check[0] = fit[0]
        with self.assertRaisesRegex(ValueError, "Repeated"):
            register(fit, check)
        # A mirrored set cannot be represented by any proper rigid transform.
        ident = image(np.ones((30, 30, 30)), np.eye(4))
        x = np.array([[4, 6, 3], [21, 6, 3], [4, 24, 3], [5, 7, 20],
                      [8, 9, 2], [10, 3, 15], [12, 14, 16]])
        y = x.copy()
        y[:, 0] = 29-y[:, 0]
        pairs = np.stack([x, y], axis=1)
        with self.assertRaisesRegex(ValueError, "Reflected"):
            rigid.register_landmarks(ident, ident, pairs[:4], pairs[4:], .01)

    def test_rigid_rotation_preserves_boundary_voxels_and_labels(self):
        xyz = np.array([[0, 0, 0], [6, 0, 0], [0, 7, 0], [0, 0, 8],
                        [5, 5, 4], [1, 5, 3], [2, 3, 6]])
        transform = np.array([[0., -1, 0, 7], [1, 0, 0, 0], [0, 0, 1, 2], [0, 0, 0, 1]])
        pairs = np.stack([xyz, nib.affines.apply_affine(transform, xyz)], axis=1)
        data = np.arange(7*8*9, dtype=np.float32).reshape(7, 8, 9)
        labels = np.where(data > 200, 4, 1).astype(np.int16)
        t1, atlas = image(data, np.eye(4)), image(labels, np.eye(4))
        target = image(np.ones((7, 8, 9, 2)), transform)
        fitted, _ = rigid.register_landmarks(t1, target, pairs[:4], pairs[4:], .01)
        np.testing.assert_allclose(fitted, transform, atol=1e-10)
        anatomy, mapped, ids, ratio = rigid.resample_anatomy(t1, atlas, target, fitted)
        np.testing.assert_array_equal(mapped, labels)
        np.testing.assert_array_equal(anatomy, data)
        np.testing.assert_array_equal(ids, [1, 4])
        np.testing.assert_array_equal(ratio, [1., 1.])

    def test_reject_nonfinite_signal_no_contrast_excess_motion_and_low_support(self):
        shape = (12, 11, 10)
        mask = np.ones(shape, dtype=bool)
        blank = np.ones((*shape, 2))
        with self.assertRaisesRegex(ValueError, "contrast"):
            rigid.estimate_motion(image(blank, np.eye(4)), mask, 0, 1, .1, .9)
        blank[..., 0] = np.nan
        with self.assertRaisesRegex(ValueError, "Invalid BOLD"):
            rigid.estimate_motion(image(blank, np.eye(4)), mask, 0, 1, .1, .9)
        with self.assertRaisesRegex(ValueError, "reached limit"):
            rigid.estimate_motion(self.images["bold"], self.images["atlas"].get_fdata() > 0,
                                  0, .01, .001, .9)
        with self.assertRaisesRegex(ValueError, "Region lost"):
            rigid.analyze(**self.images, **(self.policy | {"min_voxels": 5000}))

    def test_refuse_changed_inputs_and_unauthorized_protocol(self):
        self.spec["review"]["landmarksIndependent"] = False
        with self.assertRaisesRegex(ValueError, "Review"):
            self.run_private()
        self.spec["review"]["landmarksIndependent"] = True
        with self.assertRaisesRegex(ValueError, "digest"):
            fmri_run.run(self.manifest, "b"*64, "result.json")
        with self.assertRaisesRegex(ValueError, "output name"):
            fmri_run.run(self.manifest, "b"*64, "../result.json")
        with (self.root/"bold.nii").open("ab") as target:
            target.write(b"unexpected trailing bytes")
        with self.assertRaisesRegex(ValueError, "digest"):
            self.run_private()
        self.assertFalse((self.root/"result.json").exists())

    def test_refuse_mutation_during_analysis_and_symlink(self):
        def mutate(**kwargs):
            (self.root/"t1.nii").write_bytes(b"changed")
            return {}

        with patch.object(fmri_run, "analyze", side_effect=mutate):
            with self.assertRaisesRegex(ValueError, "digest"):
                self.run_private()
        (self.root/"t1.nii").unlink()
        (self.root/"t1.nii").symlink_to("bold.nii")
        with self.assertRaisesRegex(ValueError, "regular staged input"):
            self.run_private()
        self.assertFalse((self.root/"result.json").exists())
