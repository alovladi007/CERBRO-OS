"""Generated geometry, private pipe and public receipt tests. Never open real study inputs."""
from copy import deepcopy
from contextlib import contextmanager
import gzip
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import aneurysm_boundary as audit


def synthetic(points, transform=None, shape=(8, 9, 7)):
    if transform is None:
        transform = np.diag([.25, .5, -1.5, 1.])
    volume = np.zeros(shape, dtype=np.uint8, order="F")
    for point in points:
        volume[point] = 1
    return audit.masks.Mask(shape, 1, transform, np.flatnonzero(volume.ravel(order="F")), 1)


def oracle(points, transform, shape):
    # Independent finite native support and complete pairwise distance matrix.
    def boundary(mask):
        exposed = [p for p in mask if any(tuple(p[j]+(sign if j == i else 0) for j in range(3)) not in mask
                                          for i in range(3) for sign in (-1, 1))]
        return np.array(exposed) @ matrix.T

    def directed(distances):
        values = sorted(distances)
        return (values[-1-len(values)//20], np.mean(np.array(values) > .5))

    rows = []
    matrix = transform[:3, :3].astype(np.float32).astype(float)
    a = boundary(points)
    for axis in range(3):
        for sign in (-1, 1):
            moved = {tuple(p[j]+(sign if j == axis else 0) for j in range(3))
                     for p in points if 0 <= p[axis]+sign < shape[axis]}
            b = boundary(moved)
            d = np.linalg.norm(a[:, None, :]-b[None, :, :], axis=2)
            ref, missed = directed(d.min(axis=1))
            pred, excess = directed(d.min(axis=0))
            surface = 1-(missed*len(a)+excess*len(b))/(len(a)+len(b))
            dice = 2*len(points & moved)/(len(points)+len(moved))
            rows.append([max(ref, pred), surface, dice, np.linalg.norm(matrix[:, axis]), missed, excess])
    return np.mean(rows, axis=0)


class BoundaryChecks(unittest.TestCase):
    def test_generated_identity_unclipped_exact_tolerance_and_asymmetric_clipping(self):
        with audit.bridge() as child:
            row, errors, clipped = audit.one(synthetic({(4, 4, 3)}), child)
            np.testing.assert_allclose(row, [.75, 2/3, 0, .75, 1/3, 1/3], rtol=0, atol=1e-14)
            self.assertEqual(errors, (0., 0.))
            self.assertEqual(clipped, 0)
            affine = np.array([[0, -.81, .13, 333], [.31, .25, 0., .012], [.04, 0, -1.2, -120.],
                               [0., 0., 0., 1.]])
            # A cavity, disconnected points and both ends of the same row.
            points = {(x, y, z) for x in range(2, 6) for y in range(2, 6) for z in range(2, 5)}
            points.remove((4, 4, 3))
            points.update({(0, 3, 1), (7, 3, 1), (5, 8, 2), (3, 1, 0)})
            mask = synthetic(points, affine)
            result, errors, clipped = audit.one(mask, child)
            self.assertEqual(clipped, 4)
            self.assertLessEqual(errors[0], 1e-10)
            self.assertLessEqual(errors[1], 1e-12)
            np.testing.assert_allclose(result, oracle(points, affine, mask.shape), rtol=0, atol=1e-12)

    def test_generated_extension_stream_to_both_numerical_implementations(self):
        header = nib.Nifti1Header(endianness=">")
        header.set_data_shape((5, 7, 8))
        header.set_data_dtype(np.int16)
        header.set_sform(np.diag([.25, .5, -1.5, 1.]), code=1)
        header.set_zooms((.25, .5, 1.5))
        header["xyzt_units"], header["vox_offset"] = 2, 368
        header["scl_slope"], header["scl_inter"] = 1., 0.
        extension = bytes((1, 0, 0, 0))+struct.pack(">ii", 16, 17)+b"opaque!!"
        values = np.zeros((5, 7, 8), dtype=">i2")
        values[3, 4, 5] = 1
        payload = gzip.compress(header.binaryblock+extension+values.tobytes(order="F"), mtime=0)
        with TemporaryDirectory() as folder, audit.bridge() as child:
            root = Path(folder)
            source = audit.source.private_path(root, "generated")
            source.write_bytes(payload)
            source.chmod(0o600)
            item = audit.reader.Object(len(payload), sha256(payload).hexdigest(), audit.reader.identity(source.stat()))
            row, errors, clipped = audit.compare_one(root, "generated", item, child)
            self.assertEqual(clipped, 0)
            self.assertEqual(errors, (0., 0.))
            self.assertEqual(row[0], .75)
            source.write_bytes(payload[:-1]+b"x")
            with self.assertRaises(audit.reader.Blocked):
                audit.compare_one(root, "generated", item, child)

    def test_clipping_never_wraps_or_yields_an_undefined_partial_score(self):
        mask = synthetic({(0, 0, 1), (7, 0, 1)})
        xyz = np.array(np.unravel_index(mask.foreground, mask.shape, order="F"))
        shape, lo, _, _, _ = audit.serialized_grid(mask, xyz)
        moved = audit.native_shift(xyz, mask.shape, lo, shape, 0, -1)
        target = np.unravel_index(moved, shape, order="F")
        np.testing.assert_array_equal(np.array(target).ravel()+lo, (6, 0, 1))
        with self.assertRaisesRegex(audit.Blocked, "emptyShift"), audit.bridge() as child:
            audit.one(synthetic({(0, 2, 3)}), child)
        with self.assertRaisesRegex(audit.Blocked, "child"), audit.bridge() as child:
            # Force a different *ordered offset* with exactly the expected point count.
            real = audit.native_shift
            def altered(*args):
                result = real(*args)
                result[0] += 1
                return result
            with patch.object(audit, "native_shift", side_effect=altered):
                audit.one(synthetic({(2, 2, 2)}), child)

    def test_directed_ranks_affine_checks_and_empty_crop(self):
        for n, expected in [(19, 18.), (20, 18.), (21, 19.)]:
            distances = np.column_stack((np.arange(n), np.zeros((n, 2))))
            self.assertEqual(audit.directed(distances, np.zeros((1, 3))), (n-1, expected))
        single = synthetic({(1, 1, 1)})
        xyz = np.array([[1], [1], [1]])
        bad = audit.masks.crop(single, xyz)
        bad["affine"][1][3] += .1
        with patch.object(audit.masks, "crop", return_value=bad), self.assertRaisesRegex(audit.Blocked, "geometry"):
            audit.serialized_grid(single, xyz)
        with patch.object(audit.masks, "crop", return_value=None), self.assertRaisesRegex(audit.Blocked, "crop"):
            audit.serialized_grid(single, xyz)
        with self.assertRaisesRegex(audit.Blocked, "boundaryCount"):
            audit.boundary_points(np.array([], dtype="<u4"), (1, 1, 1), np.eye(3))

    def test_forged_directional_results_overlap_clipping_and_symmetric_swap(self):
        truth = dict(referencePoints=3, predictedPoints=2, missedPoints=1, excessPoints=0,
                     reference95Mm=.75, predicted95Mm=.12, hd95Mm=.75, surfaceDice=.8, voxelDice=.4)
        metadata = dict(method=audit.METHOD, toleranceMm=.5, status="measured", voxels=70)
        expected = (1, 1, 2, .4)
        response = dict(forward={**truth, **metadata}, reverse={**audit.swapped(truth), **metadata},
                        overlap=[1, 1, 2], clipped=1)
        row, errors = audit.verify_shift(response, truth, expected, 1, .25, 70)
        self.assertEqual(errors, (0., 0.))
        self.assertEqual(row, (.75, .8, .4, .25, 1/3, 0.))
        for key, value in [("referencePoints", True), ("predictedPoints", 9), ("excessPoints", 1),
                           ("missedPoints", 0), ("reference95Mm", -.0001), ("predicted95Mm", float("nan")),
                           ("hd95Mm", .50001), ("surfaceDice", 1.1), ("voxelDice", None),
                           ("voxels", 80), ("method", "other"), ("toleranceMm", .51), ("status", "empty")]:
            altered = deepcopy(response)
            altered["forward"][key] = value
            with self.assertRaises(audit.Blocked):
                audit.verify_shift(altered, truth, expected, 1, .25, 70)
        for altered in [{**response, "reverse": response["forward"]}, {**response, "overlap": [2, 1, 1]},
                        {**response, "clipped": 0}]:
            with self.assertRaises(audit.Blocked):
                audit.verify_shift(altered, truth, expected, 1, .25, 70)
        with self.assertRaisesRegex(audit.Blocked, "stepBound"):
            audit.displacement(truth, .25, False)
        with self.assertRaisesRegex(audit.Blocked, "stepBound"):
            audit.displacement({**truth, "predictedPoints": 3, "hd95Mm": .2}, .25, False)
        with self.assertRaisesRegex(audit.Blocked, "affineControl"):
            audit.identity({"rejected": 2}, 1, 2)
        with self.assertRaisesRegex(audit.Blocked, "identity"):
            audit.identity({"rejected": 3, "identity": {**metadata, **truth, "referencePoints": 1,
                "predictedPoints": 1, "missedPoints": 0, "surfaceDice": 1-1e-13, "voxelDice": 1,
                "reference95Mm": 0., "predicted95Mm": 0., "hd95Mm": 0.}}, 1, 70)

    def test_equal_weight_at_each_level_and_blocked_interval(self):
        visits = {("a", 1): [1], ("a", 2): [2, 3], ("b", 1): [4], ("c", 1): [5], ("c", 2): [6]}
        vec = lambda x: [x, .1, .3, 1., .45, 1.]
        scores = {("a", 1): [vec(0)], ("a", 2): [vec(.5), vec(1.5)], ("b", 1): [vec(3)],
                  ("c", 1): [vec(99)]}
        r = audit.summarize("primary", ["a", "b", "c"], visits, scores)
        self.assertEqual([r[k] for k in ("identifiers", "visits", "masks", "directions")], [2, 3, 4, 24])
        self.assertEqual(r["means"]["hd95Mm"], 1.75)
        self.assertEqual(r["meanHd95IntervalMm"], [.5, 3.])
        self.assertEqual(r["seed"], 394911)
        scores["a", 2].pop()
        with self.assertRaisesRegex(audit.Blocked, "coverage"):
            audit.summarize("primary", ["a", "b"], visits, scores)

    def test_original_split_fixed_coverage_dice_and_independent_interval(self):
        visits = {(str(i), 0): ["m"] for i in range(156)}
        scores, expected = {}, {}
        for group, codes in audit.reference.metrics.split(visits).items():
            n, people, encounters, images, directions = audit.COVERAGE[group]
            for i, person in enumerate(codes[:people]):
                for visit in range(2 if i < encounters-people else 1):
                    size = 2 if not visit and i < images-encounters else 1
                    visits[person, visit] = ["m"]*size
                    scores[person, visit] = [[float(i), .1, .5, .9, .2, .3]]*size
            expected[group] = dict(expectedIdentifiers=n, identifiers=people, visits=encounters, masks=images,
                                   directions=directions, means={"dice": .5})
        actual = audit.groups(visits, scores, {"groups": expected})
        for group, seed in (("primary", 394911), ("replication", 394912)):
            n = expected[group]["identifiers"]
            draws = np.random.default_rng(seed).integers(n, size=(10000, n)).mean(axis=1)
            self.assertEqual(actual[group]["meanHd95IntervalMm"], np.percentile(draws, [2.5, 97.5]).tolist())
        expected["primary"]["means"]["dice"] = .6
        with self.assertRaisesRegex(audit.Blocked, "priorDice"):
            audit.groups(visits, scores, {"groups": expected})
        expected["primary"]["masks"] += 1
        with self.assertRaisesRegex(audit.Blocked, "coverage"):
            audit.groups(visits, scores, {"groups": expected})

    def test_complete_control_path_generated_only_incomplete_identifier_is_never_scored(self):
        header = nib.Nifti1Header()
        header.set_data_shape((3, 3, 3))
        header.set_data_dtype("u1")
        header.set_sform(np.diag([.25, .5, -1.5, 1.]), code=1)
        header.set_zooms((.25, .5, 1.5))
        header["xyzt_units"], header["vox_offset"] = 2, 368
        header["scl_slope"], header["scl_inter"] = 1., 0.
        extension = bytes((1, 0, 0, 0))+struct.pack("<ii", 16, 17)+b"opaque!!"
        measured = gzip.compress(header.binaryblock+extension+bytes(13)+b"\x01"+bytes(13), mtime=0)
        header["xyzt_units"], header["vox_offset"] = 0, 352
        missing = gzip.compress(header.binaryblock+bytes(4)+b"must-never-decode", mtime=0)
        target = {"groups": {}, "headers": dict(objects=198, candidates=151, excludedNoUnits=47, framedBlocks=151)}
        visits = {(str(i), 0): [] for i in range(156)}
        included = set()
        for group, codes in audit.reference.metrics.split(visits).items():
            n, people, encounters, images, directions = audit.COVERAGE[group]
            target["groups"][group] = dict(expectedIdentifiers=n, identifiers=people, visits=encounters,
                                            masks=images, directions=directions, means={"dice": 0.})
            for i, person in enumerate(codes[:people]):
                included.add(person)
                for visit in range(2 if i < encounters-people else 1):
                    size = 2 if not visit and i < images-encounters else 1
                    visits[person, visit] = [(person, visit, index) for index in range(size)]
        incomplete = [str(i) for i in range(156) if str(i) not in included]
        for i, person in enumerate(incomplete):
            visits[person, 0] = [(person, 0, index) for index in range(2 if i < 10 else 1)]
        controls = {key: measured if key[0] in included or key == (incomplete[0], 0, 0) else missing
                    for keys in visits.values() for key in keys}
        files = {key: audit.reader.Object(len(data), sha256(data).hexdigest(), ()) for key, data in controls.items()}

        @contextmanager
        def generated(_root, key, size, previous):
            self.assertEqual(previous, files[key])
            self.assertEqual(size, len(controls[key]))
            yield BytesIO(controls[key]), None

        with patch.object(audit.reader, "verified_stream", generated):
            result = audit.comparison(None, visits, files, target)
        self.assertEqual(result["headers"], target["headers"])
        checks = result["checks"]
        self.assertEqual([checks[key] for key in ("identities", "affineRejections", "exactShiftedForegrounds",
                         "independentComparisons", "swaps", "unclippedStepChecks")], [151, 453, 906, 906, 906, 906])
        self.assertEqual(checks["maxDistanceDiscrepancyMm"], 0.)
        for group, row in result["groups"].items():
            self.assertEqual(row["identifiers"], target["groups"][group]["identifiers"])
            self.assertEqual(row["meanHd95IntervalMm"], [.75, .75])
            self.assertEqual(row["means"]["hd95Mm"], .75)
            self.assertEqual(row["means"]["voxelDice"], 0.)
            self.assertAlmostEqual(row["means"]["surfaceDice"], 2/3)
        self.assertNotIn("opaque", json.dumps(result))

    def test_public_pins_replay_digest_and_early_stops(self):
        approved, _ = audit.method_lock()
        versions = {**audit.initial.provenance()["versions"], "scipy": audit.scipy.__version__}
        if versions == audit.VERSIONS:
            report = audit.provenance(approved)
            self.assertEqual(report["codeLock"], approved)
            self.assertEqual(report["license"], "CC0")
            self.assertNotIn("groups", report)
        else:
            # Portable generated checks must still test the private replay's refusal.
            with self.assertRaisesRegex((audit.reader.Blocked, audit.Blocked), "runtime"):
                audit.provenance(approved)
        with patch.object(audit.source, "storage", side_effect=AssertionError("read")), self.assertRaisesRegex(
                audit.Blocked, "codeLock"):
            audit.run(None, None, "0"*64)
        prior = json.loads((ROOT/"docs/ANEURYSM-EXTENSIONS-RESULTS.json").read_bytes())
        with patch.object(audit.reference, "run", return_value=prior):
            self.assertEqual(audit.exact_replay(None), prior)
            prior["status"] = "wrong"
            with self.assertRaisesRegex(audit.Blocked, "priorReplay"):
                audit.exact_replay(None)
        with patch.object(audit, "MAX_RSS_KIB", 1), self.assertRaisesRegex(audit.Blocked, "memory"):
            audit.guard()

    def test_closed_inventory_identity_and_private_staging(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp)
            root, original = path/"closed", path/"original"
            for folder in (root, original):
                folder.mkdir(mode=0o700)
            self.assertEqual(audit.layout(root, original), (root, original))
            with self.assertRaisesRegex(audit.Blocked, "contents"):
                audit.verify_staging(root, original)
            (path/".git").mkdir()
            with self.assertRaisesRegex(audit.Blocked, "workingDirectory"):
                audit.layout(root, original)
            (path/".git").rmdir()
            names = [str(i) for i in range(242)]
            pins = {str(j): sha256(b"generated").hexdigest() for j in range(3)}
            inputs = {}
            for name in names+["metadata/"+key for key in pins]:
                for folder in (root, original):
                    filename = audit.source.private_path(folder, name)
                    filename.write_bytes(b"generated")
                    filename.chmod(0o600)
                item = audit.source.private_path(root, name)
                if name in names:
                    inputs[name] = audit.reader.Object(9, sha256(b"generated").hexdigest(),
                                                        audit.reader.identity(item.stat()))
            with patch.object(audit.reader, "verify_inputs", return_value=({}, inputs)), patch.object(
                    audit.source, "PINS", pins):
                audit.verify_staging(root, original)
                target = audit.source.private_path(original, "0")
                target.write_bytes(b"incorrect")
                with self.assertRaisesRegex(audit.reader.Blocked, "sourceChanged"):
                    audit.verify_staging(root, original)
                (root/"extra").touch(mode=0o600)
                with self.assertRaisesRegex(audit.Blocked, "contents"):
                    audit.verify_staging(root, original)


if __name__ == "__main__":
    unittest.main()
