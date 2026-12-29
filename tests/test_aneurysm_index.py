"""No-network controls for the Lausanne mask and repeat quality protocol."""
from collections import Counter
import gzip
from hashlib import md5, sha256
from itertools import permutations
import json
import os
from pathlib import Path
import pickle
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import aneurysm_index as audit
import aneurysm_masks as masks
import aneurysm_metrics as metrics
import aneurysm_source as source


def raw_mask(values=None, affine=None):
    if values is None:
        values = np.zeros((8, 7, 6), dtype=np.uint8)
        values[2:5, 3:6, 4] = 1
    if affine is None:
        affine = np.diag([.5, 1.5, 2., 1.])
        affine[:3, 3] = [-12., 21., -19.]
    img = nib.Nifti1Image(values, affine, dtype=values.dtype)
    img.header.set_xyzt_units("mm")
    img.set_qform(affine, 1)
    img.set_sform(affine, 1)
    return bytearray(img.to_bytes())


def edit(raw, offset, fmt, value):
    result = bytearray(raw)
    struct.pack_into("<"+fmt, result, offset, value)
    return result


def cost_fixture():
    return np.broadcast_to(np.arange(10)[:, None, None, None], (10, 2, 2, 2)).astype(float)


class Source(unittest.TestCase):
    def test_no_implicit_replace_or_follow_links(self):
        with tempfile.TemporaryDirectory() as folder:
            root = source.storage(Path(folder))
            with self.assertRaises(ValueError):
                source.storage(ROOT)
            key = "README"
            source.save(root, key, b"bad")
            with patch.object(source, "get") as online:
                with self.assertRaises(ValueError):
                    source.obtain(root, key, {})
                online.assert_not_called()
            with self.assertRaises(FileExistsError):
                source.save(root, key, b"replace")
            self.assertEqual(source.load(root, key, 3), b"bad")
            linked = root/"linked"
            linked.symlink_to(root)
            with self.assertRaises(ValueError):
                source.storage(linked)
            source.private_path(root, "pointer").symlink_to(source.private_path(root, key))
            with self.assertRaises(OSError):
                source.load(root, "pointer", 3)
            root.chmod(0o750)
            with self.assertRaises(ValueError):
                source.storage(root)

    def test_frozen_lists_fail_closed_and_partial_input_cannot_be_scored(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            with patch.object(source, "retrieve_listing", return_value=b"[]"):
                with self.assertRaises(ValueError):
                    source.listing(root, "git", True)
            self.assertEqual(list(root.iterdir()), [])
            spec = {k: (len(k), md5(k.encode(), usedforsecurity=False).hexdigest()) for k in ("one", "two")}
            source.save(root, "one", b"one")
            seen = []
            self.assertFalse(audit.verified_branch(root, list(spec), spec, seen))
            self.assertFalse(seen)
            source.save(root, "two", b"two")
            self.assertTrue(audit.verified_branch(root, list(spec), spec, seen))
            self.assertEqual(len(seen), 2)
            with self.assertRaises(ValueError):
                source.verify("two", b"TWO", spec)
            with patch.object(source, "get") as online:
                with self.assertRaises(KeyError):
                    source.obtain(root, "anatomical-volume", spec)
                online.assert_not_called()

    def test_assignment_requires_all_visits_and_no_pickle_execution(self):
        strings = ["sub-%03d_ses-20010101" % i for i in range(284)]
        sessions = {tuple(key.split("_")) for key in strings}
        binary = [pickle.dumps(x, protocol=3) for x in (strings[:38], strings[38:])]
        self.assertEqual(Counter(metrics.methods(binary, sessions).values()), {"voxelwise": 38, "weak": 246})
        for data in (binary[:1], binary[::-1], [binary[0]+b"x", binary[1]],
                     [pickle.dumps([str], protocol=3), binary[1]], [b"cposix\nsystem\n.", binary[1]]):
            self.assertEqual(set(metrics.methods(data, sessions).values()), {"unknown"})
        self.assertEqual(set(metrics.methods(binary, sessions | {("sub-000", "ses-20010102")}).values()),
                         {"unknown"})

    def test_release_filter_and_partition(self):
        case = "sub-001/ses-20000101/"
        stem = "sub-001_ses-20000101"
        path = source.MASK+"%sanat/%s_desc-Lesion_1_mask.nii.gz" % (case, stem)
        self.assertTrue(source.MASK_NAME.fullmatch(path))
        self.assertFalse(source.MASK_NAME.fullmatch(path.replace("Lesion_1", "brain")))
        self.assertFalse(source.MASK_NAME.fullmatch(path.replace("001", "002", 1)))
        visits = {(str(i), visit) for i in range(156) for visit in (1, 2)}
        parts = metrics.split(visits)
        self.assertEqual(len(parts["primary"]), 104)
        self.assertEqual(len(parts["replication"]), 52)
        self.assertTrue(set(parts["primary"]).isdisjoint(parts["replication"]))
        self.assertEqual(parts, metrics.split(list(reversed(sorted(visits)))))


class Grids(unittest.TestCase):
    def test_strict_headers_binary_encoding_and_volume(self):
        data = raw_mask()
        mask = masks.decode(gzip.compress(data))
        self.assertAlmostEqual(mask.voxel_ml, .0015)
        self.assertEqual(len(mask.foreground), 9)
        for dtype in (np.uint8, np.int16, np.float32):
            values = np.zeros((6, 8, 4), dtype=dtype)
            values[:, 2:5, 1] = 255
            mask = masks.decode(gzip.compress(raw_mask(values)))
            self.assertEqual(mask.label, 255)
            np.testing.assert_array_equal(mask.foreground, np.flatnonzero(values.ravel(order="F")))
        invalid = [(123, "B", 1), (252, "h", 2), (254, "h", 6), (108, "f", 356),
                   (112, "f", 2), (116, "f", .5), (80, "f", 0), (80, "f", 1),
                   (292, "f", 100), (292, "f", float("nan")), (348, "B", 1), (40, "h", 4),
                   (42, "h", -5), (352, "B", 2), (352, "B", 255)]
        for pos, fmt, val in invalid:
            with self.subTest(pos=pos, val=val):
                self.assertIsNone(masks.inspect_mask(gzip.compress(edit(data, pos, fmt, val)))[0])
        for bad in (data[:-1], data+b"x", raw_mask(np.ones((4, 3, 2), np.uint8)),
                    raw_mask(np.zeros((2, 4, 3), np.int16)), raw_mask(np.full((3, 5, 7), np.nan, np.float32))):
            self.assertIsNone(masks.inspect_mask(gzip.compress(bad))[0])
        with patch.object(masks, "MAX_BYTES", len(data)-1):
            self.assertEqual(masks.inspect_mask(gzip.compress(data))[1], "size")
        with patch.object(masks, "MAX_POSITIVE", 8):
            self.assertEqual(masks.inspect_mask(gzip.compress(data))[1], "foregroundLimit")

    def test_streamed_foreground_ordinals_survive_whole_zero_slabs(self):
        values = np.zeros((256, 256, 33), dtype=np.int16)
        values[0, 0, 8] = values[-1, -1, -1] = 1
        raw = gzip.compress(raw_mask(values))
        image = masks.decode(raw)
        self.assertEqual(image.foreground.tolist(), [2**19, values.size-1])
        self.assertIsNone(masks.inspect_mask(raw[:-3])[0])
        self.assertIsNone(masks.inspect_mask(raw+gzip.compress(b"extra"))[0])
        with masks.CrossCheck() as checker:
            values = checker.evaluate(image)
            self.assertEqual(values[1], 0.)
            self.assertEqual(checker.rejections, 3)

    def test_affine_corners_spacing_and_singular_axes(self):
        raw = raw_mask()
        self.assertIsNotNone(masks.inspect_mask(gzip.compress(edit(raw, 292, "f", -12.0005)))[0])
        self.assertEqual(masks.inspect_mask(gzip.compress(edit(raw, 292, "f", -12.002)))[1], "affineConflict")
        only_s = edit(raw, 252, "h", 0)
        singular = edit(edit(only_s, 284, "f", 1.5), 300, "f", 0)
        self.assertEqual(masks.inspect_mask(gzip.compress(singular))[1], "singularAffine")
        self.assertEqual(masks.inspect_mask(gzip.compress(edit(only_s, 280, "f", 1)))[1], "spacingConflict")
        a = np.eye(4)
        b = np.eye(4)
        b[0, 0] += .00008
        self.assertFalse(masks.agree(a, b, (300, 1, 1)))

    def test_both_signs_cannot_wrap_or_replace_a_loss_at_either_edge(self):
        expected = []
        rng = np.random.default_rng(121)
        with masks.CrossCheck() as checker:
            for shape in ((1, 4, 5), (12, 10, 6), (4, 8, 4)):
                volume = rng.random(shape) < .27
                volume[0, 0, 0] = volume[-1, -1, -1] = True
                mask = masks.decode(gzip.compress(raw_mask(volume.astype(np.uint8))))
                xyz = np.array(np.unravel_index(mask.foreground, mask.shape, order="F"))
                with self.assertRaises(ValueError):
                    masks.shifts(mask, xyz[:, ::-1])
                _, shifts = masks.shifts(mask, xyz)
                expected.clear()
                for axis in range(3):
                    for sign in (-1, 1):
                        moved = np.zeros(shape, bool)
                        for point in np.argwhere(volume):
                            point[axis] += sign
                            if 0 <= point[axis] < shape[axis]:
                                moved[tuple(point)] = True
                        expected.append((np.sum(moved & volume), np.sum(moved & ~volume), np.sum(~moved & volume)))
                self.assertEqual([row[:3] for row in shifts], expected)
                checker.evaluate(mask)
            self.assertEqual(checker.report(), dict(checkedCrops=3, unsupportedCrops=0, shiftedPairs=18,
                rejectedAffineControls=9, maxBrowserScoreDiscrepancy=0.))

    def test_exact_halo_origin_matches_original_oblique_coordinates(self):
        a = np.array([[0., -1.5, 0., 2.], [.5, 0., 0., 3.], [0., 0., 2., 1.], [0., 0., 0., 1.]])
        image = masks.decode(gzip.compress(raw_mask(affine=a)))
        xyz = np.array(np.unravel_index(image.foreground, image.shape, order="F"))
        data = masks.crop(image, xyz)
        local = np.array(np.unravel_index(data["points"], data["shape"], order="F"))
        np.testing.assert_allclose(np.array(data["affine"]) @ np.vstack([local, np.ones(len(local.T))]),
                                   a[:3] @ np.vstack([xyz, np.ones(len(xyz.T))]))
        self.assertIsNone(masks.crop(masks.Mask((500, 500, 500), 1, a, np.array([0, 1]), 1),
                                    np.array([[0, 499]]*3)))

    def test_union_volume_and_mismatch_gate(self):
        raw = raw_mask()
        other = np.eye(4)
        other[2, 3] = 5
        with masks.CrossCheck() as checker:
            def check(first, last):
                return audit.visit_result(map(gzip.compress, (first, last)), checker, Counter(), Counter())
            rows, volume, ok = check(raw, raw)
            self.assertTrue(ok)
            self.assertAlmostEqual(volume, 9*.0015)
            self.assertEqual(len(rows), 2)
            rows, volume, ok = check(raw, raw_mask(affine=other))
            self.assertFalse(ok)
            self.assertIsNone(volume)


class Aggregates(unittest.TestCase):
    def test_permutation_count_matches_complete_independent_enumeration(self):
        for n in range(2, 8):
            cost = np.random.default_rng(8*n).integers(0, 12, size=(n, n))
            values = [sum(cost[range(n), p]) for p in permutations(range(n))]
            exact = metrics.assignment_tail(cost)
            self.assertEqual(exact["permutations"], len(values))
            self.assertEqual(exact["noLarger"], sum(v <= np.trace(cost) for v in values))

    def test_rank_distances_with_ties_and_with_a_reversed_sequence(self):
        pair = cost_fixture()
        results = metrics.repeat_registration(pair)
        self.assertEqual(results["exactTail"]["noLarger"], 1)
        self.assertEqual(results["combined"]["within"], 0.)
        self.assertEqual(metrics.repeat_registration(pair*0)["exactTail"]["fraction"], 1.)
        pair[:, 1, 1, 1] *= -1
        result = metrics.repeat_registration(pair)
        self.assertAlmostEqual(result["combined"]["within"], 5/(9*4))
        self.assertAlmostEqual(result["stages"]["struct2tof"]["within"], 5/(9*2))
        pair[1:6, 1] = pair[0, 1]
        expected = 0.
        for stage in range(2):
            for column in range(2):
                x = pair[:, 1, stage, column]
                mid = np.array([np.where(np.sort(x) == v)[0].mean() for v in x])
                expected += np.mean(np.abs(np.arange(10)-mid))/36
        self.assertAlmostEqual(metrics.repeat_registration(pair)["combined"]["within"], expected)
        with self.assertRaises(ValueError):
            metrics.repeat_registration(pair[:9])
        for raw in (b"neigh_corr,mut_inf\n1,nan\n", b"mut_inf,neigh_corr\n3,4\n",
                    b"neigh_corr,mut_inf\n1,2\n1,2\n"):
            with self.assertRaises(ValueError):
                metrics.metric_row(raw)
        self.assertEqual(metrics.metric_row(b"neigh_corr,mut_inf\r\n-.12,0.7\r\n"), [-.12, .7])

    def test_equal_weights_nested_within_complete_identifier_only(self):
        ids = list(range(11))
        visits = {(p, 1): [None] for p in ids}
        visits[0, 2] = [None]*9
        visits[10, 2] = [None]
        def record(gap):
            return [1., 1-gap, gap, 0., 0., .5, 1., 2.]
        scores = {(p, 1): [record(0)] for p in ids}
        scores[0, 2] = [record(1)]*9
        scores[10, 1] = [record(1)]
        result = metrics.summarize("primary", ids, visits, scores)
        self.assertEqual(result["identifiers"], 10)
        self.assertEqual(result["visits"], 11)
        self.assertEqual(result["masks"], 19)
        self.assertAlmostEqual(result["means"]["gap"], .05)
        self.assertEqual(result["gap95"], [0., .15])
        self.assertEqual(metrics.summarize("primary", ids, visits, scores), result)
        self.assertEqual(metrics.summarize("primary", ids[:9], visits, scores)["status"], "withheld")

    def test_repeat_volume_minimum_ten_complete_pairs(self):
        repeats = {i: (1, 3) for i in range(10)}
        volumes = {(i, j): float(j) for i in repeats for j in range(1, 4)}
        self.assertEqual(metrics.repeat_burden(repeats, volumes)["medianAbsoluteRelativeChange"], 1.)
        del volumes[9, 3]
        self.assertIsNone(metrics.repeat_burden(repeats, volumes)["medianAbsoluteRelativeChange"])

    def test_digests_bind_plan_and_browser_library(self):
        methods = audit.provenance()
        self.assertEqual(methods["codeSha256"]["lesion-masks.mjs"], masks.MASK_SHA)
        self.assertEqual(methods["planSha256"], sha256((ROOT/"docs/ANEURYSM-INDEX-PLAN.md").read_bytes()).hexdigest())

    def test_full_generated_release_scores_by_identifier_with_exact_cross_checks(self):
        # A centered three-by-three-by-three cube retains two layers in every direction.
        values = np.zeros((7, 7, 7), dtype=np.uint8)
        values[2:5, 2:5, 2:5] = 1
        cube = gzip.compress(raw_mask(values))
        views, repeats, quality, objects = {}, {}, {}, {}
        for number in range(284):
            p = f"sub-{number:03d}"
            count = 3 if number == 0 else 2 if number <= 9 or number == 156 else 1
            sessions = [f"ses-200001{v+1:02d}" for v in range(count)]
            if count > 1 and number < 156:
                repeats[p] = sessions[0], sessions[-1]
            for t in sessions:
                quality[p, t] = {}
                if number >= 156:
                    continue
                if p in repeats and t in repeats[p]:
                    for stage in source.STAGES:
                        key = source.QC+f"{p}/{t}/{p}_{t}_reg_quality_metrics_{stage}.csv"
                        quality[p, t][stage] = (key, 0, "")
                        objects[key] = f"neigh_corr,mut_inf\n{number},0.4\n".encode()
                views[p, t] = []
                for i in (range(2) if 10 <= number < 41 else range(1)):
                    key = source.MASK+f"{p}/{t}/anat/{p}_{t}_desc-Lesion_{i+1}_mask.nii.gz"
                    views[p, t].append(key)
                    objects[key] = cube
        spec = {k: (len(v), "") for k, v in objects.items()}
        for key in source.INFO:
            objects[key] = b"metadata"
        def fake_read(root, key, unused):
            return objects[key]
        with tempfile.TemporaryDirectory() as folder, patch.object(source, "release_info"), \
             patch.object(source, "inventory", return_value=(spec, views, quality, repeats)), \
             patch.object(source, "read", side_effect=fake_read):
            report = audit.run(Path(folder))
            self.assertEqual(report["assignment"], "unavailable")
            self.assertEqual(report["repeatRegistration"]["exactTail"]["noLarger"], 1)
            result = report["maskAudit"]
            self.assertEqual(result["identifiersPassing"], 156)
            self.assertEqual(result["checks"]["checkedCrops"], 198)
            self.assertEqual(result["checks"]["rejectedAffineControls"], 594)
            self.assertEqual(result["checks"]["shiftedPairs"], 1188)
            self.assertEqual(result["repeatVolume"]["medianAbsoluteRelativeChange"], 0.)
            for summary in result["groups"].values():
                self.assertAlmostEqual(summary["means"]["gap"], 1/3)
                self.assertAlmostEqual(summary["means"]["jaccard"], .5)
                self.assertEqual(summary["means"]["clipped"], 0)
            self.assertNotIn("sub-", json.dumps(report))
            # An unavailable mask blocks the entire mask endpoint independently of registration.
            del objects[next(k for k in spec if source.MASK_NAME.fullmatch(k))]
            blocked = audit.run(Path(folder))
            self.assertEqual(blocked["maskAudit"], {"status": "blocked"})
            self.assertEqual(blocked["repeatRegistration"], report["repeatRegistration"])

    def test_released_counts_block_effects_and_keep_registration_independent(self):
        raw = (ROOT/"docs/ANEURYSM-INDEX-RESULTS.json").read_text()
        r = json.loads(raw)
        self.assertNotRegex(raw, r"sub-\d+|ses-\d+|\.nii\.gz")
        self.assertEqual(r["verifiedInputs"], 242)
        self.assertEqual(r["inputsSha256"], "45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15")
        self.assertEqual(r["manifestSha256"], source.PINS)
        self.assertEqual(r["assignment"], "unverified")
        self.assertEqual(r["codeSha256"], audit.provenance()["codeSha256"])
        result = r["maskAudit"]
        self.assertEqual(result["status"], "withheld")
        self.assertEqual(result["failedMaskReasons"], dict(extensions=151, units=47))
        self.assertEqual(sum(result["failedMaskReasons"].values()), r["inventory"]["masks"])
        self.assertEqual(result["eligibleMasks"], 0)
        self.assertEqual(result["completedBootstrapGroups"], 0)
        self.assertIsNone(result["repeatVolume"]["medianAbsoluteRelativeChange"])
        self.assertIsNone(result["checks"]["maxBrowserScoreDiscrepancy"])
        for name, n in (("primary", 104), ("replication", 52), ("unknown", 156)):
            row = result["groups"][name]
            self.assertEqual(row["expectedIdentifiers"], n)
            self.assertEqual(row["identifiers"], 0)
            self.assertNotIn("means", row)
        qc = r["repeatRegistration"]
        self.assertEqual(qc["pairs"], 10)
        self.assertEqual(qc["offDiagonalPairs"], 90)
        self.assertEqual(qc["exactTail"]["permutations"], 3628800)
        self.assertEqual(qc["exactTail"]["noLarger"], 46942)
        self.assertAlmostEqual(qc["exactTail"]["fraction"], 46942/3628800)
        for name, value in qc["combined"].items():
            self.assertAlmostEqual(value, np.mean([row[name] for row in qc["stages"].values()]))
        article = (ROOT/"docs/ANEURYSM-INDEX-RESULTS.md").read_text()
        self.assertIn(r["plan"], article)
        for row in [*qc["stages"].values(), qc["combined"]]:
            self.assertIn(" | ".join(f"{v:.6f}" for v in row.values()), article)

    @unittest.skipUnless(os.environ.get("CEREBRO_ANEURYSM_CACHE"), "optional verified private cache")
    def test_exact_replay(self):
        result = audit.run(Path(os.environ["CEREBRO_ANEURYSM_CACHE"]))
        self.assertEqual(json.dumps(result, indent=2, allow_nan=False)+"\n",
                         (ROOT/"docs/ANEURYSM-INDEX-RESULTS.json").read_text())


if __name__ == "__main__":
    unittest.main()
