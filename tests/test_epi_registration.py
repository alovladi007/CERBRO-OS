"""Generated controls for one private, frozen T1-to-mean-EPI audit. No study inputs."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
import datetime as dt
import fcntl
import gzip
from hashlib import sha256
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import runpy
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import epi_registration as qc


def rigid_x(degrees, shift):
    c, s = np.cos(np.deg2rad(degrees)), np.sin(np.deg2rad(degrees))
    m = np.eye(4)
    m[:3, :3] = [[1, 0, 0], [0, c, -s], [0, s, c]]
    m[:3, 3] = shift
    return m


def fixture():
    # Angled, anisotropic anatomy and reversed storage along the first functional axis.
    grid = np.array([[.96, -.96, 0, 9.8], [.72, 1.28, 0, -15],
                     [0, 0, 1.8, 11.3], [0, 0, 0, 1]])
    tx = rigid_x(21, [18.5, 35, -9.2])
    flip = np.diag([-1., 1., 1., 1.])
    flip[0, 3] = 31
    x, y, z = np.indices((32, 30, 28))
    mask = ((x-14)/13)**2 + ((y-14)/12)**2 + ((z-13)/11)**2 < 1
    mask &= ~((x > 19) & (z < 10) & (y < 16))
    values = 220 + 25*np.sin(x*.44+y*.47) + .41*x*z - 5*y + 71*np.cos(z*.63+x*.35)
    values = values.astype(np.float32)
    functional = 1400-2*values[::-1]
    images = {k: qc.Volume(np.asfortranarray(v), a, 1) for k, v, a in (
        ("t1", values, grid), ("t1Mask", mask, grid), ("meanEpi", functional, tx @ grid @ flip),
        ("epiMask", mask[::-1], tx @ grid @ flip))}
    fit = [[8, 14, 13], [14, 20, 13], [14, 14, 8], [18, 13, 17]]
    check = [[9, 10, 9], [20, 10, 15], [13, 19, 17], [10, 16, 20], [17, 17, 8]]

    def pair(xyz):
        source = grid @ np.r_[xyz, 1.]
        return [source[:3].tolist(), (tx @ source)[:3].tolist()]

    today = dt.date.today().isoformat()
    plan = dict(schema=qc.METHOD, t1ToMeanEpiRasMm=tx.tolist(),
                landmarks=dict(fit=list(map(pair, fit)), check=list(map(pair, check))),
                review=dict(purpose="local-research", reviewer="private-review-code",
                            reviewedOn=today, expiresOn=today, processingCleared=True,
                            pairAndMeanVerified=True, landmarksIndependent=True,
                            masksIndependent=True, transformFrozen=True),
                policy=dict(maxLandmarkMm=.01, minSpreadMm=.5, minFieldFraction=.99,
                            minDice=.98, minForegroundFraction=.98, minCommonSamples=512,
                            minCommonFraction=.3, shiftMm=1.2, turnDegrees=5, minNmiMargin=.001))
    return images, plan


def encode(image, version=1):
    values = image.values.astype(np.uint8) if image.values.dtype == bool else image.values
    cls = nib.Nifti1Image if version == 1 else nib.Nifti2Image
    result = cls(values, image.affine)
    result.set_sform(image.affine, image.code)
    result.set_qform(image.affine, image.code)
    result.header.set_xyzt_units("mm")
    return result.to_bytes()


def edited(data, **changes):
    h = nib.Nifti1Header(data[:348], check=False)
    for key, value in changes.items():
        h[key] = value
    return h.binaryblock + data[348:]


class NumericalChecks(unittest.TestCase):
    def setUp(self):
        self.images, self.plan = fixture()

    def test_oblique_reflected_voxel_storage_and_reversed_intensities(self):
        report = qc.audit(self.images, self.plan)
        self.assertEqual(report["issues"], [])
        self.assertEqual(report["status"], "within-reviewed-limits")
        self.assertEqual(report["landmarks"]["check"]["count"], 5)
        self.assertLess(report["landmarks"]["check"]["maxMm"], 1e-10)
        for grid in report["coverage"].values():
            self.assertEqual(grid["dice"], 1)
            self.assertEqual(grid["inField"], grid["nativeForeground"])
            self.assertEqual(grid["intersection"], grid["nativeForeground"])
            self.assertAlmostEqual(grid["nativeMl"], grid["nativeForeground"]*1.2*1.6*1.8/1000)
        info = report["contrast"]
        self.assertEqual(len(info["nmi"]), 13)
        self.assertTrue(all(1 <= nmi <= 2.000001 for nmi in info["nmi"].values()))
        self.assertGreater(info["nmi"]["nominal"], 1.65)
        self.assertLess(info["common"], info["sampled"])
        self.assertAlmostEqual(info["margin"], info["nmi"]["nominal"] -
                               max(v for k, v in info["nmi"].items() if k != "nominal"))
        self.plan["landmarks"]["fit"] = []
        self.assertEqual(set(qc.audit(self.images, self.plan)["landmarks"]), {"check"})

    def test_shift_probe_recovers_better_neighbor_without_changing_transform(self):
        self.plan["t1ToMeanEpiRasMm"][0][3] += 1.2
        original = deepcopy(self.plan)
        report = qc.audit(self.images, self.plan)
        self.assertEqual(self.plan, original)
        self.assertEqual(report["status"], "review-required")
        self.assertIn("check-landmark-error", report["issues"])
        self.assertIn("t1-dice", report["issues"])
        self.assertIn("contrast-margin", report["issues"])
        self.assertAlmostEqual(report["landmarks"]["check"]["rmsMm"], 1.2)
        self.assertLess(report["contrast"]["margin"], 0)
        scores = report["contrast"]["nmi"]
        self.assertEqual(max(scores, key=scores.get), "shiftR-")

    def test_turn_is_about_fixed_epi_centroid_in_world_axes(self):
        image = self.images["epiMask"]
        ijk = np.argwhere(image.values).mean(axis=0)
        pivot = (image.affine @ np.r_[ijk, 1.])[:3]
        tx = np.array(self.plan["t1ToMeanEpiRasMm"])
        rotate = rigid_x(-5, [0, 0, 0])
        rotate[:3, 3] = pivot - rotate[:3, :3] @ pivot
        self.plan["t1ToMeanEpiRasMm"] = (rotate @ tx).tolist()
        report = qc.audit(self.images, self.plan)
        scores = report["contrast"]["nmi"]
        self.assertEqual(max(scores, key=scores.get), "turnR+")
        self.assertLess(report["contrast"]["margin"], 0)

    def test_distinct_fields_of_view_and_volume_counts(self):
        anatomy = np.zeros((10, 9, 8), bool)
        anatomy[:, 1:-1, 1:-1] = True
        a = qc.Volume(anatomy, np.eye(4), 1)
        b = qc.Volume(anatomy[:6], np.eye(4), 1)
        issues = []
        full = qc.overlap(a, b, np.eye(4), "t1", self.plan["policy"], issues)
        crop = qc.overlap(b, a, np.eye(4), "meanEpi", self.plan["policy"], issues)
        self.assertEqual(full["nativeForeground"], 420)
        self.assertEqual(full["intersection"], 252)
        self.assertEqual(full["fieldFraction"], .6)
        self.assertEqual(full["dice"], .75)
        self.assertEqual(crop["dice"], 1)
        self.assertEqual(crop["fieldFraction"], 1)
        self.assertEqual(set(issues), {"t1-field", "t1-dice", "t1-foreground"})

    def test_coarser_epi_exposes_directional_disagreement(self):
        for role in ("meanEpi", "epiMask"):
            image = self.images[role]
            self.images[role] = qc.Volume(image.values[::2, ::2, ::2],
                                          image.affine @ np.diag([2, 2, 2, 1]), 1)
        report = qc.audit(self.images, self.plan)
        coverage = report["coverage"]
        self.assertEqual(coverage["meanEpi"]["dice"], 1)
        self.assertLess(coverage["t1"]["dice"], .98)
        self.assertEqual(coverage["t1"]["pulledForeground"],
                         8*coverage["meanEpi"]["nativeForeground"])
        self.assertGreater(report["contrast"]["margin"], 0)
        self.assertEqual(set(report["issues"]), {"t1-dice", "t1-foreground"})
        np.testing.assert_array_equal(qc.nearest(np.array([-.5-1e-12, .5+1e-12, .49, 1.49])),
                                      [0, 1, 0, 1])

    def test_inverted_rigid_transform_is_scored_as_supplied(self):
        self.plan["t1ToMeanEpiRasMm"] = np.linalg.inv(self.plan["t1ToMeanEpiRasMm"]).tolist()
        report = qc.audit(self.images, self.plan)
        self.assertIn("check-landmark-error", report["issues"])
        self.assertLess(report["coverage"]["meanEpi"]["fieldFraction"], .5)
        self.assertEqual(report["status"], "review-required")

    def test_same_scalar_data_under_different_headers_rejected(self):
        self.images["meanEpi"].values[:] = self.images["t1"].values
        with self.assertRaisesRegex(ValueError, "Duplicate image intensities"):
            qc.audit(self.images, self.plan)

    def test_gross_failure_has_zero_overlap_without_wrap_or_nmi(self):
        self.plan["t1ToMeanEpiRasMm"][2][3] -= 400
        report = qc.audit(self.images, self.plan)
        for coverage in report["coverage"].values():
            self.assertEqual(coverage["dice"], 0)
            self.assertEqual(coverage["inField"], 0)
        self.assertEqual(report["contrast"]["common"], 0)
        self.assertIn("common-support", report["issues"])
        self.assertIn("contrast-unavailable", report["issues"])
        self.assertEqual(report["contrast"]["unavailable"], "too-few-common-samples")
        self.assertNotIn("nmi", report["contrast"])

    def test_flat_image_and_sparse_common_support_cannot_clear_review(self):
        self.plan["policy"]["minCommonFraction"] = 1
        self.assertIn("common-support", qc.audit(self.images, self.plan)["issues"])
        self.images["meanEpi"].values[:] = 4
        report = qc.audit(self.images, self.plan)
        self.assertEqual(report["status"], "review-required")
        self.assertEqual(report["contrast"]["unavailable"], "insufficient-intensity-variation")
        self.assertNotIn("nmi", report["contrast"])

    def test_external_background_cannot_contaminate_common_samples(self):
        before = qc.audit(self.images, self.plan)["contrast"]
        for image, mask in [("t1", "t1Mask"), ("meanEpi", "epiMask")]:
            self.images[image].values[~self.images[mask].values] = -1e6
        self.assertEqual(qc.audit(self.images, self.plan)["contrast"], before)

    def test_stratified_sampling_crosses_chunk_boundaries(self):
        mask = np.ones((47, 40, 39), bool)
        mask[::13] = False
        space = rigid_x(28, [1, 3, 5])
        xyz, center = qc.samples(qc.Volume(np.asfortranarray(mask), space, 1))
        self.assertEqual(len(xyz), qc.MAX_SAMPLES)
        self.assertEqual(len(np.unique(xyz, axis=0)), qc.MAX_SAMPLES)
        self.assertTrue(mask[tuple(xyz.T)].all())
        np.testing.assert_allclose(center, (space @ np.r_[np.argwhere(mask).mean(0), 1])[:3])

    def test_degenerate_reused_or_invalid_landmarks(self):
        marks = self.plan["landmarks"]
        for problem in ("reuse", "outside", "background", "plane", "boolean", "too-few"):
            plan = deepcopy(self.plan)
            check = plan["landmarks"]["check"]
            if problem == "reuse":
                check[0][0] = marks["fit"][0][0]
            if problem == "outside":
                check[0][1] = [1000., 0., 0.]
            if problem == "background":
                check[0][0] = self.images["t1"].affine[:3, 3].tolist()
            if problem == "plane":
                for p in check:
                    p[0][2] = check[0][0][2]
            if problem == "boolean":
                check[0][1][1] = True
            if problem == "too-few":
                del check[2:]
            with self.subTest(problem=problem), self.assertRaises(ValueError):
                qc.audit(self.images, plan)
        self.plan["policy"]["minSpreadMm"] = 20.
        self.assertIn("check-landmark-spread", qc.audit(self.images, self.plan)["issues"])

    def test_nonrigid_reflection_invalid_policy_and_wrong_native_grid(self):
        for i, j, value in [(0, 0, -1), (0, 0, .95), (0, 1, .01), (3, 1, .001), (1, 3, True)]:
            plan = deepcopy(self.plan)
            plan["t1ToMeanEpiRasMm"][i][j] = value
            with self.subTest(i=i, j=j, value=value), self.assertRaises(ValueError):
                qc.audit(self.images, plan)
        for key, value in (("minDice", 1.01), ("minCommonSamples", 511),
                           ("shiftMm", 0), ("maxLandmarkMm", np.inf), ("minNmiMargin", False)):
            plan = deepcopy(self.plan)
            plan["policy"][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                qc.audit(self.images, plan)
        self.images["epiMask"].affine[1, 3] += .1
        with self.assertRaisesRegex(ValueError, "native grid"):
            qc.audit(self.images, self.plan)


class NativeFiles(unittest.TestCase):
    def setUp(self):
        self.images, self.plan = fixture()
        self.data = encode(self.images["t1"])
        self.mask = encode(self.images["t1Mask"])

    def read(self, data, role="t1", compressed=False):
        return qc.read_volume(BytesIO(data), compressed, role)

    def test_binary_and_scaled_scalar_streams(self):
        for version in (1, 2):
            for role in qc.LIMITS:
                native = self.images[role]
                replay = self.read(gzip.compress(encode(native, version)), role, True)
                np.testing.assert_array_equal(replay.values, native.values)
                np.testing.assert_allclose(replay.affine, native.affine, atol=1e-5, rtol=0)
        shifted = self.read(edited(self.data, scl_slope=2., scl_inter=-31.))
        np.testing.assert_array_equal(shifted.values, self.images["t1"].values*2-31)

    def test_bad_headers_and_payloads(self):
        changes = (
            dict(xyzt_units=1), dict(qform_code=0, sform_code=0), dict(sform_code=2),
            dict(qoffset_z=40), dict(srow_x=[.96, -.5, 0, 9.8], qform_code=0),
            dict(srow_y=[.96, -.96, 0, 9.8], qform_code=0), dict(bitpix=8),
            dict(vox_offset=16_000_000), dict(scl_slope=np.inf), dict(dim=[3, 500, 500, 500, 1, 1, 1, 1]),
            dict(dim=[4, 32, 30, 28, 1, 1, 1, 1]), dict(magic=b"ni1"))
        for row in changes:
            with self.subTest(key=list(row)), self.assertRaises(ValueError):
                self.read(edited(self.data, **row))
        for invalid in (self.data[:-1], self.data+b"\0", self.data[:348]+bytes([1])+self.data[349:],
                        self.data[:352]+np.float32(np.nan).tobytes()+self.data[356:]):
            with self.assertRaises(ValueError):
                self.read(invalid)
        with self.assertRaises((ValueError, EOFError, gzip.BadGzipFile)):
            self.read(gzip.compress(self.data)[:-3], compressed=True)
        with self.assertRaises(ValueError):
            self.read(gzip.compress(self.data)+gzip.compress(b"trailing"), compressed=True)

    def test_explicit_binary_masks(self):
        for data in (edited(self.mask, scl_slope=2), self.mask[:352]+bytes([2])+self.mask[353:],
                     self.mask[:352]+bytes(len(self.mask)-352),
                     self.mask[:352]+bytes([1])*(len(self.mask)-352)):
            with self.assertRaises(ValueError):
                self.read(data, "t1Mask")


class PrivateOperator(unittest.TestCase):
    def setUp(self):
        case = TemporaryDirectory()
        self.addCleanup(case.cleanup)
        self.root = Path(case.name).resolve()
        self.images, self.plan = fixture()
        self.plan["inputs"] = {}
        for role, volume in self.images.items():
            data = encode(volume, version=2 if role.startswith("t1") else 1)
            if role.startswith("t1"):
                self.stage(role, "private-case-"+role+".nii", data)
            else:
                self.stage(role, "private-case-"+role+".nii.gz", gzip.compress(data, mtime=0))
        self.stage("sourceReview", "review.txt", b"generated test of local attestation")
        self.manifest = self.root/"approved.json"
        self.output = self.root/"result.json"

    def stage(self, role, name, data):
        path = self.root/name
        path.write_bytes(data)
        path.chmod(0o600)
        self.plan["inputs"][role] = dict(name=name, sha256=sha256(data).hexdigest())

    def protocol(self, data=None):
        raw = json.dumps(self.plan).encode() if data is None else data
        self.manifest.write_bytes(raw)
        self.manifest.chmod(0o600)
        return sha256(raw).hexdigest()

    def run_audit(self):
        return qc.run(self.manifest, self.protocol(), self.output.name)

    def test_complete_private_replay_exclusive_no_raw_export(self):
        self.assertEqual(self.run_audit(), "within-reviewed-limits")
        data = self.output.read_bytes()
        self.assertEqual(self.output.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.output.stat().st_nlink, 1)
        result = json.loads(data)
        self.assertEqual(result["protocolSha256"], sha256(self.manifest.read_bytes()).hexdigest())
        self.assertEqual(result["inputSha256"],
                         {k: v["sha256"] for k, v in self.plan["inputs"].items()})
        self.assertEqual(result["codeSha256"], sha256(qc.HERE.read_bytes()).hexdigest())
        self.assertLess(len(data), 5000)
        for item in ("private-case", str(self.root), "review.txt", "t1ToMeanEpiRasMm",
                     "private-review-code", "generated test", "affine", "values", "coordinates"):
            self.assertNotIn(item, data.decode())
        with self.assertRaisesRegex(ValueError, "exists"):
            self.run_audit()
        qc.run(self.manifest, self.protocol(), "replay.json")
        self.assertEqual(data, (self.root/"replay.json").read_bytes())

    def test_review_required_preserved_cli_exit(self):
        self.plan["t1ToMeanEpiRasMm"][0][3] += 1.2
        args = [str(qc.HERE), str(self.manifest), self.protocol(), self.output.name]
        logs = StringIO()
        with patch.object(sys, "argv", args), patch.object(os, "umask"), patch.dict(os.environ), \
                redirect_stdout(logs), redirect_stderr(logs), self.assertRaises(SystemExit) as stopped:
            runpy.run_path(str(qc.HERE), run_name="__main__")
        self.assertEqual(stopped.exception.code, 3)
        self.assertEqual(json.loads(self.output.read_bytes())["status"], "review-required")
        self.assertEqual(logs.getvalue(), "Private registration audit written. review-required\n")

    def test_changed_document_wrong_protocol_and_midrun_tamper(self):
        with self.assertRaises(ValueError):
            self.protocol()
            qc.run(self.manifest, "0"*64, self.output.name)
        (self.root/"review.txt").write_bytes(b"changed document")
        with self.assertRaises(ValueError):
            self.run_audit()
        self.stage("sourceReview", "review.txt", b"restaged document")
        original = qc.audit

        def tamper(images, plan):
            report = original(images, plan)
            (self.root/plan["inputs"]["meanEpi"]["name"]).write_bytes(b"replaced")
            return report

        with patch.object(qc, "audit", side_effect=tamper), self.assertRaises(ValueError):
            self.run_audit()
        self.assertFalse(self.output.exists())

    def test_duplicate_keys_invalid_review_and_file_boundaries(self):
        raw = json.dumps(self.plan).encode()
        repeated = b'{"schema":"extra",'+raw[1:]
        with self.assertRaisesRegex(ValueError, "Repeated"):
            qc.run(self.manifest, self.protocol(repeated), self.output.name)
        original = deepcopy(self.plan)
        for flag, value in [(k, False) for k in qc.REQUIRED]+[
                ("purpose", "other"), ("expiresOn", "2001-01-01"), ("extra", True)]:
            self.plan = deepcopy(original)
            self.plan["review"][flag] = value
            with self.subTest(flag=flag), self.assertRaises(ValueError):
                self.run_audit()
        self.plan = deepcopy(original)
        self.plan["inputs"]["t1Mask"] = self.plan["inputs"]["t1"]
        with self.assertRaisesRegex(ValueError, "Repeated"):
            self.run_audit()
        self.plan = deepcopy(original)
        self.plan["inputs"]["meanEpi"]["name"] = "../outside.nii"
        with self.assertRaisesRegex(ValueError, "basename"):
            self.run_audit()
        with self.assertRaisesRegex(ValueError, "basename"):
            qc.run(self.manifest, self.protocol(), "../outside.json")
        self.assertFalse(self.output.exists())

    def test_lease_permissions_and_links(self):
        lock = os.open(self.root, os.O_DIRECTORY)
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaises(BlockingIOError):
                self.run_audit()
        finally:
            os.close(lock)
        self.root.chmod(0o750)
        with self.assertRaises(ValueError):
            self.run_audit()
        self.root.chmod(0o700)
        path = self.root/"review.txt"
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            self.run_audit()
        path.chmod(0o600)
        alias = self.root/"alias"
        os.link(path, alias)
        with self.assertRaises(ValueError):
            self.run_audit()
        path.unlink()
        path.symlink_to(alias)
        with self.assertRaises(OSError):
            self.run_audit()
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
