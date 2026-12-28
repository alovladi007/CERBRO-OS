"""Generated numeric fixtures only; no human recordings, checkpoints or GPU."""

import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from scipy.signal import resample_poly, windows

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eeg_followup as followup
import eeg_interventions as core
import openbmi_offline as fresh


def waveform(fs):
    rng = np.random.default_rng(42)
    t = np.arange(2 * fs) / fs
    return np.stack(
        [
            (i + 1) * np.sin(2 * np.pi * 10 * t + i * 0.4)
            + 3 * np.sin(2 * np.pi * 23 * t + i)
            + rng.normal(0, 0.2, len(t))
            for i in range(10)
        ]
    )


def frozen_formula(window):
    x = resample_poly(window.astype(float), 320, window.shape[1], axis=1)
    x -= x.mean(axis=0)
    x -= x.mean(axis=1, keepdims=True)
    return np.clip(x / np.sqrt(np.mean(x**2)), -8, 8).astype(np.float32)


class Tests(unittest.TestCase):
    def test_original_equivalence(self):
        for rate in (160, 250, 512, 1000):
            w = waveform(rate)
            np.testing.assert_array_equal(core.transform(w), frozen_formula(w))

    def test_gain_reference_invariance(self):
        w = waveform(160)
        shared = np.sin(np.arange(320) / 7) * 20
        np.testing.assert_allclose(core.transform(w * 32), core.transform(w), atol=2e-7, rtol=0)
        np.testing.assert_allclose(core.transform(w + shared), core.transform(w), atol=2e-7, rtol=0)
        self.assertGreater(
            np.max(abs(core.transform(w + shared, "no_car") - core.transform(w, "no_car"))), 0.5
        )
        self.assertTrue(core.qc(w, w))
        self.assertFalse(core.qc(w * 32, w * 32))

    def test_all_ablations(self):
        for rate in (160, 250, 512, 1000):
            w = waveform(rate)
            for v in core.VARIANTS:
                z = core.transform(w, v, "graz" if rate == 250 else "source")
                self.assertEqual(z.shape, (10, 320))
                self.assertEqual(z.dtype, np.float32)
                self.assertTrue(np.isfinite(z).all())
        for v in core.SOURCE_ONLY:
            self.assertEqual(core.transform(waveform(160), v).shape, (10, 320))
        with self.assertRaises(ValueError):
            core.transform(waveform(250), "rate250", "graz")

    def test_band(self):
        t = np.arange(320) / 160
        w = np.tile(np.sin(2 * np.pi * 10 * t) + np.sin(2 * np.pi * 50 * t), (10, 1))
        z = core.common_signal(w, "band8_30")
        before = abs(np.fft.rfft(w[0]))
        after = abs(np.fft.rfft(z[0]))
        self.assertLess(after[100] / before[100], 0.03)
        self.assertGreater(after[20] / before[20], 0.80)

    def test_overlap_exact(self):
        w = waveform(160)
        a = core.common_signal(w, "overlap", "source")
        b = core.common_signal(w, "overlap", "graz")
        np.testing.assert_array_equal(a[:, :40], 0)
        np.testing.assert_array_equal(a[:, 40:], w[:, 40:])
        np.testing.assert_array_equal(b[:, 40:], w[:, :280])

    def test_covariance_reference(self):
        for rate in (160, 250, 512, 1000):
            x = waveform(rate)
            x -= x.mean(axis=0)
            z = np.fft.rfft((x - x.mean(axis=1, keepdims=True)) * windows.hann(x.shape[1], sym=False))
            expected = []
            for lo, hi in core.BANDS:
                q = z[:, 2 * lo : 2 * hi]
                c = q.real @ q.real.T + q.imag @ q.imag.T
                expected.append(c / c.trace())
            actual = core.covariances(x)
            np.testing.assert_allclose(actual, expected, atol=2e-15)
            np.testing.assert_allclose(np.trace(actual, axis1=1, axis2=2), 1)
            self.assertGreaterEqual(np.linalg.eigvalsh(actual).min(), -1e-12)

    def test_people_not_trials(self):
        labels = np.array([-1, 1] + [-1] * 10 + [1] * 10)
        ids = np.array([0, 0] + [1] * 20)
        pred = np.r_[[-1, 1], -labels[2:]]
        out = core.summarize(
            labels, {"encoder_post": pred, "encoder_pre": -pred, "spatial": labels}, ids
        )
        self.assertEqual(out["models"]["encoder_post"]["balancedAccuracy"], 0.5)
        self.assertEqual(out["models"]["encoder_post"]["confusion"], [[1, 10], [10, 1]])
        self.assertEqual(out["paired"]["encoder_post-minus-spatial"]["change"], -0.5)
        self.assertEqual(
            out,
            core.summarize(labels, {"encoder_post": pred, "encoder_pre": -pred, "spatial": labels}, ids),
        )
        with self.assertRaises(ValueError):
            core.metrics([-1, 1], [-1, 1], [0, 1])

    def test_wrong_gates(self):
        with self.assertRaises(ValueError):
            core.transform(np.zeros((10, 320)))
        with self.assertRaises(ValueError):
            core.verify_original({"participants": 2, "trials": 5}, {"participants": 3, "trials": 5})
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                followup.verify_reference(Path(d))
            f = Path(d) / "out.json"
            followup.write_new(f, {"yes": True})
            with self.assertRaises(ValueError):
                followup.write_new(f, {"no": True})

    def test_fresh_mat_schema_one_record(self):
        # Generated 100 cues at 7s intervals, repeated artificial 2s waveform.
        # Float32 compact fixture, no actual EEG. Use a broadcast array to avoid disk.
        t = np.arange(100) * 7000 + 2250
        x = np.broadcast_to(np.zeros((1, 62), dtype=np.float32), (int(t[-1] + 2751), 62))
        b = {
            "fs": 1000,
            "chan": list(core.CHANNELS) + [f"X{i}" for i in range(52)],
            "class": np.array([[1, "right"], [2, "left"]], dtype=object),
            "x": x,
            "t": t,
            "y_dec": np.tile([1, 2], 50),
        }
        a = Counter()
        self.assertEqual(fresh.extract(b, a), [])
        self.assertEqual(a, {"hand": 100, "amplitude": 100})
        b["class"] = np.array([[2, "right"], [1, "left"]], dtype=object)
        with self.assertRaises(ValueError):
            fresh.extract(b, Counter())

    def test_fresh_valid_windows_and_mapping(self):
        # Sliding view of a deterministic oscillation avoids a large fixture allocation.
        t = np.arange(100) * 7000 + 2250
        n = int(t[-1] + 2751)
        trace = 40 * np.sin(2 * np.pi * 10 * np.arange(n + 61) / 1000)
        x = np.lib.stride_tricks.sliding_window_view(trace, 62)
        b = {
            "fs": 1000,
            "chan": list(core.CHANNELS) + [f"X{i}" for i in range(52)],
            "class": np.array([[1, "right"], [2, "left"]], dtype=object),
            "x": x,
            "t": t,
            "y_dec": np.tile([1, 2], 50),
        }
        a = Counter()
        rows = fresh.extract(b, a)
        self.assertEqual(len(rows), 100)
        self.assertEqual([r["label"] for r in rows[:2]], [1, -1])
        self.assertEqual(rows[0]["before"].shape, (10, 2000))
        np.testing.assert_array_equal(rows[0]["after"], x[3000:5000, :10].T)
        self.assertEqual(a, {"hand": 100})

    def test_profile(self):
        for fs in (160, 250, 512, 1000):
            p = core.profile(waveform(fs))
            self.assertTrue(np.isfinite(p).all())
            self.assertAlmostEqual(p[1:4].sum(), 1.0, places=12)

    def test_cho_qc(self):
        w = waveform(512) * 32
        x = np.zeros((14, 3584))
        x[:10, :1024] = w
        x[:10, 1408:2432] = w
        data = {
            "marker": [0],
            "left": x,
            "right": x,
            "left_voltage": [],
            "right_voltage": [],
            "left_mi": [],
            "right_mi": [],
        }
        a = followup.audit_group(data)
        self.assertEqual(a["gain32"], {"left": 1, "right": 1})
        self.assertEqual(a["gain1"], {})
        self.assertEqual(a["flags_only"], {"left": 1, "right": 1})

    def test_frozen_evidence_and_gate(self):
        report = followup.verify_reference()
        self.assertEqual(report["fits"], 100)
        self.assertEqual(
            [
                round(report["studies"][x]["models"]["post"]["balancedAccuracy"] * 100, 2)
                for x in followup.COHORTS
            ],
            [68.76, 50.60, 49.13],
        )
        followup.verify_replay(report["innerReplay"])
        for change in (
            {"complete": False},
            {"pairedByFold": [9, 10, 10, 10, 10]},
            {"verified": {"pre": 49, "post": 50}},
            {"maxAbsoluteError": 1.1e-12},
        ):
            with self.assertRaises(ValueError):
                followup.verify_replay(report["innerReplay"] | change)

    def test_mask_holds_other_sensors_fixed(self):
        w = waveform(160)
        x = core.common_signal(w, "mask_fc_cp")
        for a in [0, 5]:
            idx = [a, a + 3, a + 4]
            np.testing.assert_array_equal(x[idx], w[idx])
            for j in (1, 2):
                np.testing.assert_allclose(x[a + j], w[idx].mean(axis=0))
        self.assertFalse(np.array_equal(x, w))

    def test_restore_encoder_before_yield(self):
        enc = SimpleNamespace(preprocess=frozen_formula)

        def chooser(_):
            for _ in range(2):
                yield [enc.preprocess(waveform(512))]

        scorer = SimpleNamespace(cho_groups=chooser, graz=lambda root: list(chooser(root)))
        with tempfile.TemporaryDirectory() as d:
            for cohort in ("cho", "graz"):
                rows = followup.original_windows(enc, None, scorer, None, cohort, Path(d))
                for row in rows:
                    self.assertEqual(row[0].shape, (10, 1024))
                    self.assertIs(enc.preprocess, frozen_formula)
                    self.assertEqual(enc.preprocess(row[0]).shape, (10, 320))
            with self.assertRaises(ValueError):
                next(followup.original_windows(enc, None, scorer, None, "cho", Path(d), True))

    def test_small_matched_score(self):
        # Generated waveform batches only. Reuse the real spatial fitter and an
        # inference stub so this check needs neither model files nor a GPU.
        import cho_study as cho
        import eeg_transfer as eeg

        rng = np.random.default_rng(108)

        def sample(fs, n):
            return [
                dict(
                    before=rng.normal(size=(10, 2 * fs)),
                    after=rng.normal(size=(10, 2 * fs)),
                    label=(-1) ** i,
                )
                for i in range(n)
            ]

        train = [sample(160, 12), sample(160, 14)]
        classes = eeg.column(train, "label")
        sizes = []

        def infer(net, x):
            self.assertEqual(x.shape[1:], (1, 10, 320))
            if net == 0:
                sizes.append(len(x))
            return SimpleNamespace(numpy=lambda: (x[:, 0, 0, 1] > 0).astype(float))

        enc = SimpleNamespace(
            preprocess=frozen_formula, probabilities=infer, torch=SimpleNamespace(from_numpy=lambda x: x)
        )
        models = {w: [(n, None) for n in range(50)] for w in ("pre", "post")}
        # Last 128-sample batch straddles two participants with a short tail.
        held = [sample(250, 61), sample(250, 68)]
        out = followup.score(enc, eeg, cho, models, train, classes, iter(held), "graz")
        self.assertEqual(out["participants"], 2)
        self.assertEqual(out["trials"], 129)
        self.assertEqual(sizes, [128] * 10 + [1] * 10)
        self.assertIn("encoder_mask_fc_cp-minus-spatial_mask_fc_cp", out["paired"])
        self.assertIn("encoder_post-minus-spatial", out["paired"])
        self.assertNotIn("encoder_rate250", out["models"])
        self.assertTrue(all(np.sum(m["confusion"]) == 129 for m in out["models"].values()))
        fresh_result = followup.score(
            enc, eeg, cho, models, train, classes, [sample(1000, 4)], "openbmi"
        )
        self.assertEqual(
            set(fresh_result["models"]),
            {
                "encoder_pre",
                "encoder_post",
                "encoder_band8_30",
                "spatial",
                "spatial_pre",
                "spatial_band8_30",
            },
        )
        with self.assertRaises(ValueError):
            followup.score(enc, eeg, cho, models, train, classes, held, "source")
        with self.assertRaises(ValueError):
            followup.score(enc, eeg, cho, models, train, -classes, held, "graz")

    def test_cpu_forward_passes_on_generated_windows(self):
        from importlib.util import find_spec

        if find_spec("torch") is None:
            self.skipTest("requires the pinned CPU encoder environment")
        import cho_study as cho
        import eeg_encoder as enc
        import eeg_transfer as eeg

        rng = np.random.default_rng(88)

        def generate(n, k):
            return [
                dict(before=rng.normal(size=(10, k)), after=rng.normal(size=(10, k)), label=(-1) ** i)
                for i in range(n)
            ]

        train = [generate(12, 320), generate(14, 320)]
        y = eeg.column(train, "label")
        threads = enc.torch.get_num_threads()
        self.addCleanup(enc.torch.set_num_threads, threads)
        enc.torch.set_num_threads(1)
        with enc.torch.random.fork_rng(devices=[]):
            enc.torch.manual_seed(348)
            models = {w: [(enc.network(), None) for i in range(50)] for w in ("pre", "post")}
            for cohort, length, arms in [
                ("source", 320, 17),
                ("graz", 500, 15),
                ("cho", 1024, 15),
                ("openbmi", 2000, 6),
            ]:
                r = followup.score(enc, eeg, cho, models, train, y, [generate(4, length)], cohort)
                self.assertEqual(len(r["models"]), arms)
                self.assertTrue(all(np.sum(v["confusion"]) == 4 for v in r["models"].values()))

    def test_seal_prevents_run_reuse_and_changes(self):
        import json

        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            ref = followup.verify_reference()
            diagnostics = []
            prov = {"plan": followup.identity()}
            for cohort in followup.COHORTS:
                path = folder / (cohort + ".json")
                published = ref["studies"][cohort]
                human = published["models"]
                variants = (
                    core.VARIANTS + core.MONTAGE + (core.SOURCE_ONLY if cohort == "source" else ())
                )
                models = {"encoder_" + v: human["post"] for v in variants}
                models.update(
                    encoder_post=human["post"],
                    encoder_pre=human["pre"],
                    spatial=human["spatial"],
                    spatial_pre=human["spatial"],
                    spatial_overlap=human["spatial"],
                    spatial_mask_fc_cp=human["spatial"],
                    spatial_band8_30=human["spatial"],
                )
                followup.write_new(
                    path,
                    dict(
                        schema=followup.SCHEMA,
                        stage="diagnostic",
                        cohort=cohort,
                        original_reproduced=True,
                        provenance=prov,
                        validation_replay=ref["innerReplay"],
                        results={**published, "models": models},
                    ),
                )
                diagnostics.append(path)
            for name in fresh.names():
                (folder / name).write_text(name)
            lock = folder / "lock.json"
            args = SimpleNamespace(
                command="seal-fresh", diagnostics=diagnostics, target=folder, output=lock
            )
            args.attest_unseen = False
            args.attest_terms_reviewed = True
            with self.assertRaises(ValueError):
                followup.seal_or_check(args, ref, prov)
            args.attest_unseen = True
            followup.seal_or_check(args, ref, prov)
            args.command = "fresh"
            args.lock = lock
            args.seal_sha256 = fresh.digest(lock)
            manifest = followup.seal_or_check(args, ref, prov)
            self.assertEqual(len(manifest), 108)
            followup.consume(lock, args.seal_sha256)
            with self.assertRaises(ValueError):
                followup.consume(folder / "renamed.json", args.seal_sha256)
            with self.assertRaises(ValueError):
                followup.seal_or_check(args, ref, {"plan": {}})
            diagnostics[0].write_text(json.dumps(json.loads(diagnostics[0].read_text())))
            with self.assertRaises(ValueError):
                followup.seal_or_check(args, ref, prov)
            (folder / fresh.names()[0]).write_text("modified")
            with self.assertRaises(ValueError):
                next(fresh.groups(folder, manifest, Counter()))


if __name__ == "__main__":
    unittest.main(verbosity=2)
