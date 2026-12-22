"""Generated sleep fixture checks. No data download."""
from pathlib import Path
import sys
import unittest
import tempfile

import numpy as np
from sklearn.metrics import balanced_accuracy_score, cohen_kappa_score, f1_score, confusion_matrix

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_cassette as acquisition
import sleep_study as analysis
import sleep_batches as batches


def hypno(events):
    contents = b"+0\x14\x14\x00"+b"".join(f"+{start}\x15{length}\x14{label}\x14\x00".encode()
                                          for start, length, label in events)
    data = bytearray(512)
    data[184:192] = b"512     "
    data[192:197] = b"EDF+C"
    data[236:244] = b"1       "
    data[252:256] = b"1   "
    data[256:272] = b"EDF Annotations "
    data[472:480] = b"512     "
    return bytes(data) + contents.ljust(1024, b"\x00")


class Sleep(unittest.TestCase):
    def test_coding_and_invalid_clock(self):
        x = hypno([(0, 30, "Sleep stage W"), (30, 60, "Sleep stage 3"), (90, 30, "Sleep stage 4"),
                   (120, 30, "Movement time"), (150, 30, "Sleep stage R"), (180, 120, "Sleep stage ?")])
        np.testing.assert_array_equal(acquisition.annotation(x, 8), [0, 3, 3, 3, -2, 4, -1, -1])
        for invalid in [[(0, 31, "Sleep stage W")], [(0, 60, "Sleep stage 2"), (30, 30, "Sleep stage 1")],
                        [(10, 30, "Sleep stage R")], [(0, 30, "Sleep stage 7")]]:
            with self.assertRaises(ValueError):
                acquisition.annotation(hypno(invalid), 4)

    def test_record_layout_30_and_60_seconds(self):
        samples = np.arange(4*3*3000, dtype="<i2").reshape(4, 3, 3000)
        for blocks in (1, 2):
            raw = bytearray(b" "*1024)
            raw[184:192] = b"1024    "
            raw[236:244] = str(4//blocks).encode().ljust(8)
            raw[244:252] = str(blocks*30).encode().ljust(8)
            raw[252:256] = b"3   "
            raw[256:304] = b"".join(name.encode().ljust(16) for name in acquisition.CHANNELS)
            for at, value in [(96, "uV"), (104, "-2"), (112, "2"), (120, "-4"),
                              (128, "4"), (216, str(blocks*3000))]:
                raw[256+at*3:280+at*3] = value.encode().ljust(8)*3
            data = samples.reshape(-1, blocks, 3, 3000).transpose(0, 2, 1, 3).tobytes()
            windows, scale, offset = acquisition.header(raw+data)
            np.testing.assert_array_equal(windows.reshape(-1, 3, 3000), samples)
            np.testing.assert_array_equal(scale, [.5]*3)
            np.testing.assert_array_equal(offset, [0]*3)
            with self.assertRaises(ValueError):
                acquisition.header(raw+data[:-2])
            raw[244:252] = b"45      "
            with self.assertRaises(ValueError):
                acquisition.header(raw+data)

    def test_bands_match_sinusoidal_power_and_no_mixing(self):
        t = np.arange(3000)/100
        x = np.array([np.sin(2*np.pi*f*t) for f in (2, 6, 10)])
        values = acquisition.spectral(x[None, :, :])[0]
        np.testing.assert_allclose(np.diag(values[:, :3]), np.log10(.5), atol=1e-10)
        np.testing.assert_allclose(values[:, 6:9], np.eye(3), atol=1e-10)
        groups = analysis.columns(values[None], np.array([.3]))
        np.testing.assert_array_equal(groups["eog"].ravel(), values[2])
        np.testing.assert_array_equal(groups["eeg"].ravel(), values[:2].ravel())

    def test_subject_split_and_forbidden_inputs(self):
        keys = [f"SC4{i:02d}{j}E" for i in range(78) for j in (1, 2)]
        ids = analysis.partition(keys)
        self.assertTrue(all(ids[k] == ids[k[:5]+"2E"] for k in keys))
        self.assertEqual(set(ids.values()), set(range(78)))
        self.assertEqual(ids, analysis.partition(keys[::-1]))
        with self.assertRaises(ValueError):
            acquisition.inventory(b"bad index")

    def test_bounded_batches_equal_full_forest_bitwise(self):
        rng = np.random.default_rng(330)
        x = rng.normal(size=(1200, 24))
        y = rng.integers(5, size=1000)
        ref = analysis.classifier(150, 817).fit(x[:1000], y).predict_proba(x[1000:])
        test = x.astype(np.float32)
        got = analysis.probabilities(test[:1000], y, test[1000:])
        np.testing.assert_array_equal(ref, got)
        with tempfile.TemporaryDirectory() as folder:
            p = Path(folder)/"cache"
            for _ in range(2):
                pred = analysis.predict(test[:1000], y, test[1000:], p)
                np.testing.assert_array_equal(pred, ref.argmax(axis=1))
            p.write_bytes(b"0"*232)
            with self.assertRaises(ValueError):
                analysis.predict(test[:1000], y, test[1000:], p)

    def test_resume_inside_forest_is_exact(self):
        rng = np.random.default_rng(3819)
        x = rng.normal(size=(800, 12)).astype(np.float32)
        y = rng.integers(5, size=700)
        train, test = x[:700], x[700:]
        expected = analysis.classifier(150, 817).fit(train, y).predict_proba(test)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"partial.npz"

            def interrupt(file, key, part, total):
                batches.write_state(file, key, part, total)
                if part == 35:
                    raise InterruptedError

            with self.assertRaises(InterruptedError):
                batches.forest(train, y, test, path, "fold", interrupt)
            with self.assertRaises(ValueError):
                batches.forest(train, y, test, path, "other")
            np.testing.assert_array_equal(expected, batches.forest(train, y, test, path, "fold"))
            with np.load(path, allow_pickle=False) as a:
                corrupt = dict(a)
            corrupt["total"][0, 0] += 1
            np.savez(path, **corrupt)
            with self.assertRaises(ValueError):
                batches.forest(train, y, test, path, "fold")

    def test_pooled_metrics_and_paired_uncertainty(self):
        rng = np.random.default_rng(68)
        y = rng.integers(5, size=1000)
        pred = rng.integers(4, size=1000)
        matrix = confusion_matrix(y, pred)
        scores = analysis.metrics(matrix)
        self.assertAlmostEqual(scores["kappa"], cohen_kappa_score(y, pred))
        self.assertAlmostEqual(scores["macroF1"], f1_score(y, pred, average="macro"))
        self.assertAlmostEqual(scores["balanced"], balanced_accuracy_score(y, pred))
        by_person = np.stack([matrix, 2*matrix, matrix.T+matrix])
        result = analysis.summarize(dict.fromkeys(analysis.METHODS, by_person))
        for d in result["differences"].values():
            self.assertEqual(d["bootstrap95"], [0., 0.])
