"""Strict framing, metadata conflict, nested eligibility and optional frozen replay."""
import gzip
from io import BytesIO
import json
import os
from pathlib import Path
import struct
import sys
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import aneurysm_extensions as ext


def block(order="<", size=16, code=0, opaque=None):
    body = opaque if opaque is not None else bytes(max(size-8, 0))
    return struct.pack(order+"ii", size, code)+body


def image(order="<", blocks=None, units=2, positive=1, location=12., sign=1):
    a = np.eye(4)
    a[0, 0] = sign
    a[0, 3] = location
    points = np.zeros((4, 5, 6), np.uint8)
    points[1:3, 2, 3] = positive
    hdr = nib.Nifti1Header(endianness=order)
    hdr.set_data_shape(points.shape)
    hdr.set_data_dtype(points.dtype)
    hdr.set_qform(a, code=1)
    hdr.set_sform(a, code=1)
    hdr["xyzt_units"] = units
    hdr["scl_slope"], hdr["scl_inter"] = 1, 0
    material = block(order) if blocks is None else blocks
    hdr["vox_offset"] = 352+len(material)
    return hdr.binaryblock+bytes([bool(material), 0, 0, 0])+material+points.tobytes(order="F")


def change(raw, start, fmt, value):
    data = bytearray(raw)
    struct.pack_into("<"+fmt, data, start, value)
    return bytes(data)


def manifest():
    ids = [str(i) for i in range(156)]
    result = {}
    for i, p in enumerate(ids):
        for t in range(3 if i == 0 else 2 if i <= 9 else 1):
            result[p, t] = [(p, t, k) for k in range(2 if 10 <= i < 41 else 1)]
    return result


class Framing(unittest.TestCase):
    def test_multiblock_opaque_bodies_and_byte_orders(self):
        for order in ("<", ">"):
            opaque = b"\xff\xfe\x00text?"
            raw = gzip.compress(image(order, block(order, 16, 0, opaque)+block(order, 48, 44)))
            header = ext.inspect(raw)
            self.assertEqual((header.offset, header.blocks), (416, 2))
            mask, reason = ext.inspect(raw, decode=True)
            self.assertIsNone(reason)
            np.testing.assert_equal(mask.foreground, [69, 70])
            self.assertEqual(mask.shape, (4, 5, 6))

    def test_descriptor_guards(self):
        tests = [
            (block(), 352), (block(), 368.5), (block(), float("nan")), (block(), float("inf")),
            (block(), 4*1024**2+16), (block(">", 16), 368), (block(size=32), 368),
            (block(size=0), 368), (block(size=12), 368), (block(size=-16), 368),
            (block(size=24)+bytes(8), 384), (block(code=-1), 368), (block()[:-1], 368),
            (block()[:7], 368), (block()+bytes(16), 384), (129*block(), 352+129*16)
        ]
        for data, end in tests:
            with self.subTest(end=end, length=len(data)):
                with self.assertRaises(ext.Blocked):
                    ext.descriptors(BytesIO(data), end, "<")
        stream = BytesIO(128*block()+b"payload")
        self.assertEqual(ext.descriptors(stream, 352+128*16, "<"), 128)
        self.assertEqual(stream.read(), b"payload")

    def test_skip_bodies_in_bounded_reads(self):
        class Bounded(BytesIO):
            def read(self, n=-1):
                assert 0 <= n <= 65536
                return super().read(n)
        data = block(size=2**18)
        self.assertEqual(ext.descriptors(Bounded(data), 352+len(data), "<"), 1)

    def test_conflicts_reserved_bits_invalid_units_and_short_payloads_block(self):
        data = image()
        for pos, fmt, value in [(0, "i", 0), (40, "h", 4), (349, "B", 1), (348, "B", 0),
                                (123, "B", 1), (112, "f", 2.), (292, "f", 150.),
                                (108, "f", 384.), (254, "h", 2), (80, "f", .25)]:
            with self.subTest(pos=pos):
                with self.assertRaises(ext.Blocked):
                    ext.inspect(gzip.compress(change(data, pos, fmt, value)))
        for raw in (gzip.compress(data+b"tail"), gzip.compress(data[:-1]), gzip.compress(data)[:-4]):
            with self.assertRaises(ext.Blocked):
                ext.inspect(raw, decode=True)
        self.assertIsNone(ext.inspect(gzip.compress(image(blocks=b"", units=0))))
        with self.assertRaisesRegex(ext.Blocked, "missingUnits"):
            ext.inspect(gzip.compress(image(blocks=b"", units=0)), decode=True)

    def test_no_inference_or_label_conversion(self):
        for value, reason in ((0, "emptyOrFilled"), (2, "nonbinary"), (255, "nonbinary")):
            self.assertEqual(ext.inspect(gzip.compress(image(positive=value)), decode=True), (None, reason))
        reflected = ext.inspect(gzip.compress(image(sign=-1)), decode=True)[0]
        self.assertEqual(reflected.affine[0, 0], -1.)

    def test_reject_inconsistent_grids_before_scoring(self):
        for invalid in (image(location=12.005), image(sign=-1)):
            objects = [gzip.compress(image()), gzip.compress(invalid)]
            with self.assertRaisesRegex(ext.Blocked, "visitGrid"):
                ext.check_headers({"visit": [0, 1]}, objects.__getitem__)
        with self.assertRaisesRegex(ext.Blocked, "inventoryConflict"):
            ext.check_headers({"visit": [0]}, lambda key: gzip.compress(image()))


class Coverage(unittest.TestCase):
    def test_complete_subjects_only_and_both_groups_withheld_together(self):
        visits = manifest()
        expected = ext.metrics.split(visits)
        point = [1., .5, .5, 1/3, 0., 1., 1., 1.]
        scores = {k: [point]*len(vals) for k, vals in visits.items()}
        del scores["0", 1]
        result = ext.groups(visits, scores)
        self.assertEqual(result["status"], "measured")
        self.assertEqual(sum(row["identifiers"] for row in result["groups"].values()), 155)
        self.assertEqual(sum(row["masks"] for row in result["groups"].values()), 195)
        selected = set(expected["replication"][:24])
        keep = {k: v for k, v in scores.items() if k[0] in expected["primary"] or k[0] in selected}
        insufficient = ext.groups(visits, keep)
        self.assertEqual(insufficient["status"], "withheld")
        self.assertNotIn("means", insufficient["groups"]["primary"])
        with patch.dict(ext.FLOORS, masks=196):
            self.assertEqual(ext.groups(visits, scores)["status"], "withheld")

    def test_unchanged_comparator_on_generated_151_mask_candidates(self):
        visits = manifest()
        good, missing = gzip.compress(image()), gzip.compress(image(units=0, blocks=b""))
        read = lambda key: good if int(key[0]) < 109 else missing
        eligible, summary = ext.check_headers(visits, read)
        self.assertEqual(summary["excludedNoUnits"], 47)
        def selected_only(key):
            self.assertIn(key, eligible)
            return good
        rows, checks, failed = ext.score_visits(visits, eligible, selected_only)
        self.assertFalse(failed)
        self.assertEqual(checks["shiftedPairs"], 906)
        self.assertEqual(checks["rejectedAffineControls"], 453)
        result = ext.groups(visits, rows)
        self.assertEqual(result["status"], "measured")
        for row in result["groups"].values():
            self.assertAlmostEqual(row["means"]["dice"], 1/6)
            self.assertAlmostEqual(row["means"]["gap"], 5/6)

    def test_aggregate_preserves_original_rejection_and_complete_record_counts(self):
        original = ROOT/"docs/ANEURYSM-INDEX-RESULTS.json"
        study = ROOT/"docs/ANEURYSM-EXTENSIONS-RESULTS.json"
        result = json.loads(study.read_text())
        self.assertEqual(result["planSha256"], ext.initial.digest(ROOT/"docs/ANEURYSM-EXTENSIONS-PLAN.md"))
        self.assertEqual(result["originalReportSha256"], ext.initial.digest(original))
        self.assertEqual(result["inputsSha256"], json.loads(original.read_text())["inputsSha256"])
        self.assertEqual(json.loads(original.read_text())["maskAudit"]["eligibleMasks"], 0)
        self.assertEqual(result["codeSha256"]["aneurysm_extensions.py"], ext.initial.digest(Path(ext.__file__)))
        self.assertEqual(result["methodAssignment"], "unknown")
        self.assertNotRegex(study.read_text(), r"sub-\d+|ses-\d+|\.nii\.gz")
        headers = result["headers"]
        self.assertEqual(headers["objects"], 198)
        self.assertEqual(headers["candidates"]+headers["excludedNoUnits"], headers["objects"])
        self.assertEqual(headers["framedBlocks"], headers["candidates"])
        self.assertEqual(result["checks"]["checkedCrops"], 151)
        self.assertEqual(result["checks"]["shiftedPairs"], 906)
        self.assertEqual(result["checks"]["rejectedAffineControls"], 453)
        self.assertEqual(result["checks"]["maxBrowserScoreDiscrepancy"], 0.)
        self.assertEqual(result["status"], "measured")
        first, second = result["groups"].values()
        self.assertEqual(first["identifiers"]+second["identifiers"], 118)
        self.assertEqual(first["visits"]+second["visits"], 129)
        self.assertEqual(first["masks"]+second["masks"], 150)
        article = study.with_suffix(".md").read_text()
        self.assertIn(result["plan"], article)
        for name, row in result["groups"].items():
            self.assertEqual(row["directions"], 6*row["masks"])
            self.assertGreaterEqual(row["identifiers"], result["coverageFloors"][name])
            m = row["means"]
            self.assertAlmostEqual(m["ceiling"]-m["dice"], m["gap"])
            self.assertLessEqual(row["gap95"][0], m["gap"])
            self.assertGreaterEqual(row["gap95"][1], m["gap"])
            self.assertIn(" | ".join(f"{m[key]:.6f}" for key in ("ceiling", "dice", "gap")), article)
            self.assertIn(" to ".join(f"{v:.6f}" for v in row["gap95"]), article)
            self.assertIn(f"{100*m['clipped']:.6f}%", article)
            self.assertIn(" | ".join(f"{m[key]:.6f}" for key in ("iStepMm", "jStepMm", "kStepMm")), article)

    @unittest.skipUnless(os.environ.get("CEREBRO_ANEURYSM_CACHE"), "optional private replay")
    def test_verified_release_replay(self):
        result = ext.run(Path(os.environ["CEREBRO_ANEURYSM_CACHE"]))
        self.assertEqual(json.dumps(result, indent=2, allow_nan=False)+"\n",
                         (ROOT/"docs/ANEURYSM-EXTENSIONS-RESULTS.json").read_text())


if __name__ == "__main__":
    unittest.main()
