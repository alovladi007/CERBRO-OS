"""No download in the tests. Generated numerical controls and optional pinned phantom replay."""
from hashlib import md5, sha256
import gzip
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import epi_water_phantom as water
import epi_water_source as source


def generated():
    # Small asymmetric box with a separate high-intensity island and a linear temporal ramp.
    values = np.zeros((28, 30, 24, 52), dtype=np.int16)
    x, y, z, t = np.ogrid[:22, :22, :18, :52]
    values[3:25, 4:26, 3:21] = 1000+3*x+2*y+z+5*t
    values[0, 0, 0] = 3000
    image = nib.Nifti1Image(values, np.diag([5., 5., 5., 1.]))
    image.header.set_zooms([5., 5., 5., 3.])
    image.header.set_xyzt_units("mm", "sec")
    metadata = dict(SliceTiming=((np.arange(24)*5 % 24)/8).tolist(), RepetitionTime=3.,
                    MagneticFieldStrength=3)
    return image, metadata


class Numerical(unittest.TestCase):
    def test_component_erosion_sector_support_and_direct_integer_qc(self):
        image, _ = generated()
        fit, regions, summary = water.masks(image.dataobj[..., 4])
        self.assertEqual(summary["componentVoxels"], 22*22*18)
        self.assertFalse(fit[0, 0, 0])
        self.assertEqual(summary["sectorVoxels"], [800]*8)
        self.assertTrue(np.all(fit[regions > 0]))
        values, report = water.native_qc(image, regions > 0)
        self.assertEqual(report["voxels"], 6400)
        self.assertEqual(report["differences"], 51)
        self.assertEqual(report["maxDvarsError"], 0)
        np.testing.assert_array_equal(values["dvars"], np.full(51, 5.))
        for bad in [np.zeros((12, 12, 8)), np.ones((10, 10, 8)), np.full((15, 15, 15), np.nan)]:
            with self.assertRaises(ValueError):
                water.masks(bad)

    def test_unchanged_header_both_orders_and_direct_timing_ramp(self):
        image, metadata = generated()
        header = image.header.binaryblock
        choices, note = water.schedules(image, metadata)
        self.assertEqual(header, image.header.binaryblock)
        self.assertNotIn("SliceEncodingDirection", metadata)
        self.assertIs(note["missingExplicitDirectionRejected"], True)
        self.assertEqual(set(choices), {"k", "k-"})
        fit, regions, _ = water.masks(image.dataobj[..., 4])
        original, _ = water.native_qc(image, regions > 0)
        probes = ((7, 10), (20, 20), (27, 28))
        for key, schedule in choices.items():
            times = np.array(metadata["SliceTiming"])[::(-1 if key == "k-" else 1)]
            indices, attrition = water.targets(np.arange(52) >= 4, schedule)
            np.testing.assert_array_equal(indices, np.arange(6, 50))
            expected = water.probe_reference(image, indices, times, probes)
            base = image.dataobj[7, 10, 3:21, 0]
            correct = base+5*(indices[:, None]+(.5-times[3:21]/3))
            np.testing.assert_allclose(expected[:, 0, 3:21], correct, rtol=0, atol=1e-10)
            np.testing.assert_array_equal(expected[:, 2], 0)
            result = water.native_timing(image, regions, original, schedule, times, probes=probes)
            self.assertEqual(result["attrition"], attrition)
            self.assertEqual(result["probes"], len(indices)*24*3)
            self.assertLess(result["maxProbeError"], 1e-9)
            np.testing.assert_allclose(result["meanDvarsUnshiftedAndTimed"], [5., 5.], atol=1e-11)
            self.assertEqual(result["pairedDifferences"], len(indices)-1)

    def test_direction_and_header_conflicts_never_repaired(self):
        image, meta = generated()
        with self.assertRaises(ValueError):
            water.schedules(image, dict(meta, SliceEncodingDirection="k"))
        with self.assertRaises(ValueError):
            water.schedules(image, dict(meta, RepetitionTime=5))
        image.header.set_dim_info(slice=0)
        with self.assertRaises(ValueError):
            water.schedules(image, meta)
        image.header.set_dim_info(slice=2)
        # Header times can support only one of the two acquisition orders.
        ascending = np.arange(24)/8
        image.header.set_slice_times(ascending)
        choices, note = water.schedules(image, dict(meta, SliceTiming=ascending.tolist()))
        self.assertEqual(list(choices), ["k"])
        self.assertEqual(note["reversedOrder"], "rejected by header timing")
        with self.assertRaises(ValueError):
            water.schedules(image, meta)
        with self.assertRaises(ValueError):
            water.shape_check(image, meta)

    def test_exact_fd_limit_and_censor_neighborhood(self):
        image, meta = generated()
        schedule = water.schedules(image, meta)[0]["k"]
        motion = np.zeros((52, 6))
        motion[15:, 2] = .5
        motion[28:, 5] = -.011
        keep, summary = water.motion_policy(motion)
        self.assertTrue(keep[15])
        self.assertFalse(keep[28])
        self.assertEqual(summary["additionalRejected"], 1)
        self.assertAlmostEqual(summary["maxFdMm"], .55)
        kept, counts = water.targets(keep, schedule)
        expected = [k for k in range(6, 50) if abs(k-28) > 2]
        np.testing.assert_array_equal(kept, expected)
        self.assertEqual(counts["retained"], len(expected))

    def test_failed_fit_or_excluded_reference_never_generates_correlations(self):
        image, meta = generated()
        fit, regions, _ = water.masks(image.dataobj[..., 4])
        with patch.object(water.rigid, "estimate_motion", side_effect=ValueError("Test decline")):
            result = water.aligned(image, regions, fit, {})
            self.assertEqual(result["status"], "unavailable")
            self.assertEqual(result["reason"], "Test decline")
        motion = np.zeros((52, 6))
        motion[:4, 2] = .55
        registration = dict(motion=motion, xyz=np.argwhere(fit), correlations=np.ones((52, 2)),
                            fitVoxels=2048, reference=4)
        with patch.object(water.rigid, "estimate_motion", return_value=registration):
            result = water.aligned(image, regions, fit, {})
            self.assertFalse(result["censor"]["referenceKept"])
            self.assertEqual(result["status"], "unavailable")
            self.assertNotIn("orders", result)

    def test_projector_crosscheck_and_rank_failure(self):
        random = np.random.default_rng(172)
        motion = random.normal(size=(80, 6))*.001
        indices = np.array([k for k in range(6, 78) if k%7])
        values = random.normal(size=(len(indices), 8))
        shift = motion[indices] @ random.normal(size=(6, 8))*33+indices[:, None]*.002
        summary = water.project_pair(values+shift, values, motion, indices)
        self.assertEqual(summary["edges"], 28)
        self.assertEqual(summary["residualDf"], len(indices)-8)
        self.assertLess(summary["maxAbsoluteChange"], 1e-10)
        self.assertLess(summary["maxIndependentCorrelationError"], 1e-10)
        motion[:, 1] = motion[:, 0]
        with self.assertRaises(ValueError):
            water.project_pair(values, values, motion, indices)
        for limit in (1e-7, 1e-8):
            with self.assertRaises(RuntimeError):
                water.check_error(limit, limit)

    def test_unmodified_operators_and_verified_source_boundaries(self):
        for name, expected in water.OPERATORS.items():
            self.assertEqual(water.digest(ROOT/"scripts"/name), expected)
        self.assertEqual(water.digest(ROOT/"docs/EPI-WATER-PHANTOM-PLAN.md"), water.PLAN_SHA)
        self.assertEqual(len(source.PINS), 5)
        self.assertEqual([name for name in source.PINS if name.endswith('.nii.gz')], [source.IMAGE])
        self.assertTrue(source.IMAGE.startswith("sub-phantom02/func/"))
        with self.assertRaises(ValueError):
            source.verified("not-a-phantom", b"")
        data = b"generated fixture"
        with tempfile.TemporaryDirectory() as temp, patch.dict(
                source.PINS, {source.IMAGE: (len(data), sha256(data).hexdigest())}, clear=True):
            folder = Path(temp)
            path = folder/Path(source.IMAGE).name
            path.write_bytes(data)
            with self.assertRaisesRegex(ValueError, "annex"):
                source.read(folder, source.IMAGE)
            with patch.object(source, "ANNEX_MD5", md5(data, usedforsecurity=False).hexdigest()):
                self.assertEqual(source.read(folder, source.IMAGE), data)
                path.write_bytes(data[::-1])
                with self.assertRaisesRegex(ValueError, "SHA-256"):
                    source.read(folder, source.IMAGE)
                path.unlink()
                destination = folder/"other"
                destination.write_bytes(data)
                path.symlink_to(destination)
                with self.assertRaisesRegex(ValueError, "unsafe"):
                    source.read(folder, source.IMAGE)

    def test_nifti_bytes_preserve_native_data(self):
        image, _ = generated()
        loaded = water.bounded(gzip.compress(image.to_bytes(), mtime=0))
        np.testing.assert_array_equal(loaded.dataobj, image.dataobj)
        np.testing.assert_array_equal(loaded.affine, image.affine)
        with self.assertRaises((OSError, EOFError)):
            water.bounded(b"wrong compression")


REPORT = ROOT/"docs/EPI-WATER-PHANTOM-RESULTS.json"


class Published(unittest.TestCase):
    def test_sources_computation_and_denominators(self):
        report = json.loads(REPORT.read_text())
        self.assertEqual(report["status"], "checked")
        self.assertEqual(report["protocolCommit"], water.PLAN)
        self.assertEqual(report["planSha256"], water.PLAN_SHA)
        self.assertEqual(report["sourceCommit"], source.RELEASE)
        self.assertEqual(report["gitAnnexMd5"], source.ANNEX_MD5)
        self.assertEqual(report["files"], {name: dict(bytes=n, sha256=pin)
                                           for name, (n, pin) in source.PINS.items()})
        for script, digest in report["codeSha256"].items():
            self.assertEqual(water.digest(ROOT/"scripts"/script), digest)
        geometry = report["geometry"]
        self.assertEqual(geometry["shape"], [64, 64, 24, 150])
        self.assertEqual(geometry["trSeconds"], 3)
        self.assertIsNone(geometry["sliceAxisInHeader"])
        self.assertTrue(report["timing"]["missingExplicitDirectionRejected"])
        self.assertEqual(report["timing"]["resolved"], "k")
        motion = report["realignment"]
        self.assertEqual(motion["status"], "fitted")
        self.assertEqual(sum(motion["commonVoxels"]), report["nativeQc"]["voxels"])
        self.assertEqual(motion["commonVoxels"], report["mask"]["sectorVoxels"])
        self.assertEqual(motion["censor"]["retained"], 146)
        self.assertLess(motion["censor"]["maxFdMm"], water.FD_LIMIT)
        self.assertEqual(motion["maxControlDifferenceBetweenOrders"], 0)

    def test_every_paired_summary_and_numerical_limit(self):
        result = json.loads(REPORT.read_text())
        for key in ["maxMeanError", "maxDvarsError"]:
            self.assertEqual(result["nativeQc"][key], 0)
        self.assertEqual(result["nativeQc"]["differences"], 149)
        self.assertAlmostEqual(result["nativeQc"]["meanDvars"], 4.212800538710301, places=10)
        for order in ("k", "k-"):
            native = result["nativeOrders"][order]
            aligned = result["realignment"]["orders"][order]
            self.assertEqual(native["probes"], 142*3*24)
            self.assertLess(native["maxProbeError"], 1e-7)
            self.assertLess(aligned["maxUnshiftedError"], 1e-7)
            self.assertEqual(aligned["status"], "checked")
            for row in (native, aligned):
                counts = row["attrition"]
                self.assertEqual(counts["retained"], 142)
                self.assertEqual(sum(counts[k] for k in ("sourceRejected", "extraGuard", "edge",
                                                         "unsupported", "retained")), counts["inputFrames"])
                self.assertEqual(row["pairedDifferences"], 141)
                self.assertEqual(len(row["sectorRmsShift"]), 8)
                self.assertTrue(np.isfinite(row["sectorRmsShift"]).all())
                raw, timed = row["meanDvarsUnshiftedAndTimed"]
                self.assertGreater(raw, timed)
            corr = aligned["correlations"]
            self.assertEqual(corr["edges"], 8*7//2)
            self.assertEqual(corr["residualDf"], 142-8)
            self.assertLess(corr["maxIndependentCorrelationError"], 1e-8)
            self.assertLessEqual(corr["meanAbsoluteChange"], corr["maxAbsoluteChange"])
        orders = result["realignment"]["orders"]
        self.assertAlmostEqual(orders["k"]["correlations"]["meanAbsoluteChange"], .0170173896002)
        self.assertAlmostEqual(orders["k-"]["correlations"]["meanAbsoluteChange"], .0392442732390)

    def test_article_tables_match_report(self):
        result = json.loads(REPORT.read_text())
        article = REPORT.with_suffix(".md").read_text()
        self.assertIn(result["files"][source.IMAGE]["sha256"], article)
        self.assertIn(result["protocolCommit"], article)
        for branch, results in (("Native grid", result["nativeOrders"]),
                                ("Rigid realignment", result["realignment"]["orders"])):
            for order, label in (("k", "Increasing index"), ("k-", "Reversed")):
                record = results[order]
                initial, timed = record["meanDvarsUnshiftedAndTimed"]
                rms = record["sectorRmsShift"]
                self.assertIn(f"| {branch} | {label} | {initial:.6f} | {timed:.6f} | "
                              f"{min(rms):.6f}–{max(rms):.6f} |", article)
                if branch == "Rigid realignment":
                    corr = record["correlations"]
                    self.assertIn(f"| {label} | {corr['edges']} | {corr['meanAbsoluteChange']:.6f} | "
                                  f"{corr['maxAbsoluteChange']:.6f} |", article)

    def test_reader_never_replaces_an_existing_unverified_object(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            target = root/"README"
            target.write_bytes(b"untrusted")
            with patch.object(source, "build_opener") as opener:
                with self.assertRaises(ValueError):
                    source.acquire(root)
                opener.return_value.open.assert_not_called()
            self.assertEqual(target.read_bytes(), b"untrusted")
            root.chmod(0o750)
            with self.assertRaises(ValueError):
                source.storage(root)

    @unittest.skipUnless(os.environ.get("CEREBRO_EPI_WATER_CACHE"), "optional verified phantom replay")
    def test_pinned_phantom_replay(self):
        result = water.run(Path(os.environ["CEREBRO_EPI_WATER_CACHE"]))
        self.assertEqual(json.dumps(result, allow_nan=False, indent=2)+"\n", REPORT.read_text())
