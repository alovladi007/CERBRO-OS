"""Generated volumes only. Exercise true NIfTI proxies, timing, physical resampling and provenance."""
from copy import deepcopy
import datetime as dt
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import fmri_run
import fmri_slice_timing as st
from verify_fmri_capacity import generate, image


def volume(shape=(6, 8, 10, 56)):
    affine = np.diag([-2., 1., 3., 1.])
    bold = image(np.zeros(shape), affine)
    bold.header.set_zooms([2., 1., 3., 2.])
    return bold


def sidecar(direction="k", *, axis_length=10):
    order = np.arange(axis_length) % (axis_length // 2)
    return dict(SliceEncodingDirection=direction, RepetitionTime=2., SliceTiming=(4*order/axis_length).tolist(),
                MultibandAccelerationFactor=2)


class TimingTests(unittest.TestCase):
    def test_reflected_axis_sign_multiband_and_cubic_truth(self):
        for axis, direction in enumerate("ijk"):
            for sign in ("", "-"):
                bold = volume()
                bold.header.set_dim_info(slice=axis)
                meta = sidecar(direction+sign, axis_length=bold.shape[axis])
                offsets = np.array(meta["SliceTiming"])[::(-1 if sign else 1)]
                dims = [1, 1, 1, 1]
                dims[axis] = len(offsets)
                t = 2*np.arange(bold.shape[3])+offsets.reshape(dims)
                def truth(time):
                    return .001*time**3-.04*time**2+time+6
                bold.dataobj[:] = truth(t)
                schedule = st.timing(bold, meta, .87)
                np.testing.assert_array_equal(schedule["acquisitionSeconds"], offsets)
                self.assertEqual(schedule["acquisitionGroups"], len(offsets)//2)
                self.assertEqual(schedule["axis"], axis)
                np.testing.assert_array_equal(schedule["lags"], [-2, -1, 0, 1, 2])
                for k, corrected, raw in st.corrected_frames(bold, schedule, [2, 17, 53]):
                    np.testing.assert_allclose(corrected, truth(k*2+.87), atol=1e-11, rtol=0)
                    np.testing.assert_array_equal(raw, bold.dataobj[..., k])

    def test_known_temporal_phase_improves_in_compressed_nifti2(self):
        bold = volume()
        meta = sidecar()
        times = np.arange(56)*2+np.array(meta["SliceTiming"])[:, None]
        signal = lambda t: 5*np.sin(.12*t)+2*np.cos(.21*t)
        data = np.broadcast_to(signal(times), bold.shape).astype(np.float32)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)/"native.nii.gz"
            stored = nib.Nifti2Image(data, bold.affine)
            stored.header.set_xyzt_units("mm", "sec")
            stored.header.set_zooms(bold.header.get_zooms())
            nib.save(stored, path)
            native = st._native(path)
            self.assertIsInstance(native, nib.Nifti2Image)
            schedule = st.timing(native, meta, 1)
            error = []
            for i, shifted, raw in st.corrected_frames(native, schedule, np.arange(2, 54)):
                error.append([np.mean((x-signal(2*i+1))**2) for x in (shifted, raw)])
            rmse = np.sqrt(np.mean(error, axis=0))
            self.assertLess(rmse[0], .003)
            self.assertGreater(rmse[1], .2)
            self.assertFalse(native.in_memory)

    def test_probe_deviation_predicts_actual_sinusoid_error_even_near_nyquist(self):
        # 100 equally spaced targets cover an integer number of cycles at every probe.
        bold = volume((6, 8, 10, 104))
        meta = sidecar()
        schedule = st.timing(bold, meta, 1.)
        offsets = np.array(meta["SliceTiming"]) / 2
        targets = np.arange(2, 102)
        for probe in schedule["frequencyResponse"]:
            omega = 2*np.pi*probe["cyclesPerTr"]
            bold.dataobj[:] = np.cos(omega*(np.arange(104) + offsets[:, None]))
            actual = np.array([v[0, 0, :].copy() for _, v, _ in st.corrected_frames(bold, schedule, targets)])
            expected = np.cos(omega*(targets+.5))
            relative = np.linalg.norm(actual-expected[:, None], axis=0)/np.linalg.norm(expected)
            gains = np.linalg.norm(actual, axis=0)/np.linalg.norm(expected)
            self.assertAlmostEqual(relative.max(), probe["maxComplexDeviation"], places=11)
            np.testing.assert_allclose([gains.min(), gains.max()], probe["gainRange"], atol=1e-11, rtol=0)
        self.assertLess(schedule["frequencyResponse"][0]["maxComplexDeviation"], .001)
        self.assertGreater(schedule["frequencyResponse"][-1]["maxComplexDeviation"], .9)

    def test_guarded_windows_never_read_rejected_frames_or_wrap(self):
        bold = volume()
        schedule = st.timing(bold, sidecar(), .9)
        keep = np.ones(56, dtype=bool)
        keep[[0, 1, 20, 21, 50]] = False
        indices, counts = st.supported(keep, schedule["lags"], 1, 2, 24)
        exclude = {0, 1, 2, 3, 19, 20, 21, 22, 23, 49, 50, 51, 52}
        expected = [k for k in range(2, 54) if not set(range(k-2, k+3)) & exclude]
        np.testing.assert_array_equal(indices, expected)
        self.assertEqual(sum(counts.values())-counts["inputFrames"], 56)
        with patch.object(st.rigid, "_frame", wraps=st.rigid._frame) as frame:
            for _ in st.corrected_frames(bold, schedule, indices):
                pass
            calls = [call.args[1] for call in frame.call_args_list]
            self.assertFalse(set(calls) & exclude)
            self.assertEqual(len(calls), len(set(calls)))
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            next(st.corrected_frames(bold, schedule, [0]))
        for terms, first in ((6, 0), (24, 1)):
            ok, _ = st.supported(np.ones(56, dtype=bool), [0], 0, 0, terms)
            np.testing.assert_array_equal(ok, np.arange(first, 56))

    def test_reject_ambiguous_or_contradictory_acquisition_metadata(self):
        meta = sidecar()
        for update in (dict(RepetitionTime=1), dict(VolumeTiming=[0, 2]), dict(SliceEncodingDirection="x"),
                       dict(SliceTiming=[1]*9), dict(SliceTiming=[0]*9+[True]), dict(SliceTiming=[0]*9+[np.nan]),
                       dict(SliceTiming=[0]*9+[2]), dict(DelayTime=.5), dict(MultibandAccelerationFactor=1)):
            with self.subTest(update=update), self.assertRaises(ValueError):
                st.timing(volume(), meta | update, .5)
        for target in (2., -.1, None, True, float("inf")):
            with self.assertRaises(ValueError):
                st.timing(volume(), meta, target)
        bold = volume()
        bold.header.set_dim_info(slice=1)
        with self.assertRaisesRegex(ValueError, "axis"):
            st.timing(bold, meta, .5)
        bold.header.set_dim_info(slice=2)
        bold.header.set_slice_times(np.arange(10)*.1)
        with self.assertRaisesRegex(ValueError, "acquisition"):
            st.timing(bold, meta, .5)

    def test_joint_projection_matches_independent_least_squares_at_original_frame_times(self):
        rng = np.random.default_rng(839)
        n, tr = 180, 1.5
        motion = rng.normal(size=(n, 6))*[.2, .2, .2, .003, .003, .003]
        keep = np.ones(n, dtype=bool)
        keep[[0, 30, 50, 51, 101, 126, 159]] = False
        idx, _ = st.supported(keep, np.arange(-2, 3), 0, 0, 24)
        params = dict(motion_terms=24, highpass_seconds=100, min_df=20, max_condition=1e7)
        basis = [np.ones(n), np.arange(n)]
        diff = np.diff(motion, axis=0, prepend=motion[:1])
        for block in [motion, diff, motion**2, diff**2]:
            basis.extend(block.T)
        for k in range(1, 6):
            basis.append(np.cos(np.pi*k*(np.arange(n)+.5)/n))
        design = np.stack(basis, axis=1)[idx]
        observed = [rng.normal(size=(len(idx), 4))+design@rng.normal(size=(design.shape[1], 4))
                    for _ in range(2)]
        report = st.project(*observed, motion, idx, tr, **params)
        self.assertEqual(report["columns"], 31)
        self.assertEqual(report["residualDf"], len(idx)-31)
        for series, key in zip(observed, ["corrected", "unshifted"]):
            fitted = design @ np.linalg.lstsq(design, series, rcond=None)[0]
            corr = np.corrcoef((series-fitted).T)
            np.testing.assert_allclose(report[key], corr[np.triu_indices(4, 1)], atol=1e-9, rtol=0)
        self.assertLess(report["maxRelativeProjection"], 1e-10)
        for policy in (dict(min_df=len(idx)), dict(max_condition=1.01), dict(highpass_seconds=1.)):
            with self.assertRaises(ValueError):
                st.project(*observed, motion, idx, tr, **(params | policy))
        motion[:, 4] = motion[:, 3]
        with self.assertRaisesRegex(ValueError, "Dependent"):
            st.project(*observed, motion, idx, tr, **params)


class PrivateRun(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        cls.root = Path(tmp.name)
        inputs, _, policy = generate(cls.root)
        path = cls.root/"bold.nii"
        source = nib.load(path)
        data = np.asarray(source.dataobj)
        extended = np.concatenate([data, data[..., :16]], axis=3)
        nib.save(nib.Nifti1Image(extended, source.affine, source.header), path)
        inputs["bold"]["sha256"] = st.digest(path)
        today = dt.date.today().isoformat()
        attested = dict(reviewer="private-operator", processingCleared=True, purpose="local-research",
                        reviewedOn=today, expiresOn=today, sourceReviewSha256="a"*64)
        spec = dict(schema=st.rigid.METHOD, inputs=inputs, analysis=policy, review=attested | dict(landmarksIndependent=True))
        manifest = cls.root/"first.json"
        manifest.write_text(json.dumps(spec))
        prior = fmri_run.run(manifest, st.digest(manifest), "motion.json")
        cls.prior = json.loads(prior.read_text())
        metadata = dict(SliceEncodingDirection="k-", RepetitionTime=1.5,
                        SliceTiming=[i/6 for i in range(9)]*2, MultibandAccelerationFactor=2,
                        PatientName="forbidden-text")
        sidecar = cls.root/"timing.json"
        sidecar.write_text(json.dumps(metadata))
        cls.policy = dict(reference_seconds=.75, before=0, after=0, motion_terms=6, highpass_seconds=None,
                          min_df=20, min_retained=30, max_condition=1e6)
        cls.spec = dict(schema=st.SCHEMA, analysis=cls.policy, review=attested | dict(timingVerified=True, nativeUncorrected=True),
                        inputs={k: inputs[k] for k in ("bold", "atlas")} |
                        dict(motion=dict(name=prior.name, sha256=st.digest(prior)),
                             sidecar=dict(name=sidecar.name, sha256=st.digest(sidecar))))

    def execute(self, spec, target="followup.json"):
        path = self.root/"protocol.json"
        path.write_text(json.dumps(spec))
        return st.run(path, st.digest(path), target)

    def test_integrated_streaming_against_realignment_control(self):
        original = nib.arrayproxy.ArrayProxy.__array__
        def guard(proxy, *args, **kwargs):
            if len(proxy.shape) == 4:
                raise AssertionError("Full native run loaded")
            return original(proxy, *args, **kwargs)
        with patch.object(nib.arrayproxy.ArrayProxy, "__array__", guard):
            path = self.execute(self.spec)
        raw = path.read_text()
        result = json.loads(raw)
        self.assertEqual(path.stat().st_mode & 0o777, 0o600)
        for word in ("forbidden-text", "private-operator", str(self.root), "bold.nii"):
            self.assertNotIn(word, raw)
        self.assertEqual(result["schema"], st.SCHEMA)
        self.assertEqual(result["motionProtocolSha256"], self.prior["protocolSha256"])
        self.assertEqual(result["inputSha256"]["bold"], self.spec["inputs"]["bold"]["sha256"])
        self.assertEqual(result["commonVoxels"], self.prior["commonVoxels"])
        self.assertEqual(result["targetIndices"], list(range(2, 46)))
        self.assertEqual(result["qc"]["pairedDifferences"], 43)
        self.assertLess(result["qc"]["maxNativeMeanError"], 1e-7)
        self.assertEqual(result["connectivity"]["residualDf"], 36)
        self.assertGreater(result["connectivity"]["maxCorrelationChange"], 0)
        with self.assertRaisesRegex(ValueError, "exists"):
            self.execute(self.spec)
        self.assertEqual(path.read_text(), raw)

    def test_exact_acquisition_target_reproduces_prior_without_timing_shift(self):
        bold, atlas = (st._native(self.root/name) for name in ("bold.nii", "atlas.nii"))
        matched = dict(RepetitionTime=1.5, SliceEncodingDirection="k", SliceTiming=[.75]*18)
        result = st.analyze(bold, atlas, matched, self.prior, **self.policy)
        self.assertEqual(result["attrition"]["retained"], 48)
        self.assertEqual(result["connectivity"]["maxCorrelationChange"], 0)
        self.assertEqual(result["connectivity"]["residualDf"], self.prior["residualDf"])
        np.testing.assert_allclose(result["connectivity"]["corrected"], self.prior["features"][2:], atol=1e-10)

    @unittest.skipUnless(sys.platform.startswith("linux"), "Linux command resource cap")
    def test_private_cli_under_resource_cap(self):
        # Measure only this process. Other test subprocesses may have had a higher peak.
        probe = """
import os, resource, runpy, sys
sys.argv = sys.argv[1:]
sys.path.insert(0, os.path.dirname(sys.argv[0]))
runpy.run_path(sys.argv[0], run_name="__main__")
print(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024)
"""
        path = self.root/"checked.json"
        path.write_text(json.dumps(self.spec))
        cli = [sys.executable, "-B", "-c", probe, str(Path(st.__file__).resolve()), str(path)]
        ok = subprocess.run([*cli, st.digest(path), "cli.json"], capture_output=True, timeout=180)
        self.assertEqual(ok.returncode, 0, ok.stderr)
        self.assertEqual(ok.stdout.splitlines()[0], b"Private timing report written.")
        self.assertLess(int(ok.stdout.splitlines()[1]), 400_000_000)
        out = json.loads((self.root/"cli.json").read_text())
        self.assertEqual(out["attrition"]["retained"], 44)
        self.assertEqual(out["connectivity"]["residualDf"], 36)
        self.assertEqual(out["protocolSha256"], st.digest(path))

    def test_rejected_samples_cannot_affect_adjacent_interpolation(self):
        bold, atlas = (st._native(self.root/name) for name in ("bold.nii", "atlas.nii"))
        metadata = json.loads((self.root/"timing.json").read_text())
        # Simulate two successive DVARS rejections without reading those frames.
        report = deepcopy(self.prior)
        report["policy"]["dvarsLimit"] = 1000
        report["qc"]["dvars"][19:21] = [1001, 1001]
        report["keep"][20:22] = [False, False]
        report["retained"] -= 2
        clean = st.analyze(bold, atlas, metadata, report, **self.policy)
        original = st.rigid._frame
        def poison(source, index):
            if index in (20, 21):
                raise AssertionError("Rejected source frame reached interpolation")
            return original(source, index)
        with patch.object(st.rigid, "_frame", poison):
            result = st.analyze(bold, atlas, metadata, report, **self.policy)
        np.testing.assert_array_equal(result["connectivity"]["corrected"], clean["connectivity"]["corrected"])
        expected = list(range(2, 18))+list(range(24, 46))
        self.assertEqual(result["targetIndices"].tolist(), expected)
        self.assertEqual(result["qc"]["pairedDifferences"], len(expected)-2)
        self.assertEqual(result["attrition"]["sourceRejected"], 2)
        self.assertEqual(result["attrition"]["unsupported"], 4)

    def test_censor_mask_motion_and_common_support_cannot_drift(self):
        bold, atlas = (st._native(self.root/name) for name in ("bold.nii", "atlas.nii"))
        metadata = json.loads((self.root/"timing.json").read_text())
        for key in ["fdMm", "keep", "mappedVoxels", "commonVoxels", "means", "dvars"]:
            report = deepcopy(self.prior)
            group = report if key in report else report["qc"]
            if key == "keep":
                group[key][8] = False
            else:
                group[key][min(8, len(group[key])-1)] += 1
            with self.subTest(key=key), self.assertRaises(ValueError):
                st.analyze(bold, atlas, metadata, report, **self.policy)
        with self.assertRaisesRegex(ValueError, "Insufficient supported"):
            st.analyze(bold, atlas, metadata, self.prior, **(self.policy | dict(min_retained=45)))

    def test_exclusive_output_review_pins_and_invalid_sidecars(self):
        for name in ("timingVerified", "processingCleared", "nativeUncorrected"):
            spec = deepcopy(self.spec)
            spec["review"][name] = False
            with self.assertRaisesRegex(ValueError, "Review"):
                self.execute(spec, "refused.json")
        spec = deepcopy(self.spec)
        spec["inputs"]["motion"]["sha256"] = "0"*64
        with self.assertRaisesRegex(ValueError, "digest"):
            self.execute(spec, "refused.json")
        with self.assertRaisesRegex(ValueError, "basename"):
            self.execute(self.spec, "../escape.json")
        for key, raw in [("motion", json.dumps(self.prior | {"codeSha256":{}})),
                         ("sidecar", '{"SliceTiming": [], "SliceTiming": []}'),
                         ("sidecar", '{"SliceTimingCorrected": true}')]:
            spec = deepcopy(self.spec)
            alternate = self.root/"alternate.json"
            alternate.write_text(raw)
            spec["inputs"][key] = dict(name=alternate.name, sha256=st.digest(alternate))
            with self.assertRaises(ValueError):
                self.execute(spec, "refused.json")
        self.assertFalse((self.root/"refused.json").exists())

    def test_reject_input_substitution_during_projection_and_unsafe_nifti_offset(self):
        side = self.root/"temporary.json"
        side.write_bytes((self.root/"timing.json").read_bytes())
        spec = deepcopy(self.spec)
        spec["inputs"]["sidecar"]["name"] = side.name
        def replace(*args, **kwargs):
            side.write_text("{}")
            return {}
        with patch.object(st, "analyze", side_effect=replace), self.assertRaisesRegex(ValueError, "digest"):
            self.execute(spec, "refused.json")
        self.assertFalse((self.root/"refused.json").exists())
        header = nib.Nifti1Header()
        header.set_data_offset(2**26)
        bad = self.root/"bad.nii"
        bad.write_bytes(header.binaryblock+bytes(4))
        with self.assertRaisesRegex(ValueError, "offset"):
            st._native(bad)
