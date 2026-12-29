"""Generated arrays and existing public group tables only. No private replay or input discovery."""
import ast
from copy import deepcopy
from hashlib import sha256
import inspect
import math
import os
from pathlib import Path
import struct
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import sleep_checkpoint as study
from sleep_checkpoint import scalar


def generated():
    primary = np.zeros((37, 5))
    primary[np.arange(36), np.arange(36) % 5] = np.arange(36)+1
    primary[36] = [-0., .25, .25, 0., 0.]
    alternative = primary.copy()
    alternative[0, 0] += 1e-11
    return primary, alternative


def payload(models):
    return b"SLPCP001"+bytes.fromhex(study.PLAN_SHA)+study.coefficient_bytes(models)


def decode(data):
    return scalar.decode(data, sha256(data).hexdigest())


def slots():
    def group(prefix, n, doubles, suffix):
        result = {}
        for person in range(n):
            for night in range(1, 2+(person < doubles)):
                key = f"{prefix}{person:02d}{night}{suffix}"
                result[key] = {kind: ("unused", sha256(f"toy-{key}-{kind}".encode()).hexdigest())
                               for kind in ("PSG", "Hypnogram")}
        return result
    return group("SC4", 78, 75, "E"), group("ST7", 22, 22, "J")


class CheckpointTests(unittest.TestCase):
    def test_independent_imports_exact_offsets_and_signed_zero(self):
        tree = ast.parse(inspect.getsource(scalar))
        imports = {a.name for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
        imports.update(n.module for n in ast.walk(tree) if isinstance(n, ast.ImportFrom))
        self.assertEqual(imports, {"hashlib", "os", "struct", "stat", "math"})
        self.assertEqual(tuple(inspect.signature(scalar.predict).parameters), ("features", "block"))
        models = generated()
        raw = payload(models)
        self.assertEqual(len(raw), 3000)
        self.assertEqual(raw[:8], b"SLPCP001")
        self.assertEqual(raw[8:40].hex(), study.PLAN_SHA)
        for offset, model in zip((40, 1520), models, strict=True):
            self.assertEqual(raw[offset:offset+1480], struct.pack("<185d", *model.flatten()))
            self.assertEqual(raw[offset+1440:offset+1448].hex(), "0000000000000080")
        blocks = decode(raw)
        self.assertEqual(blocks[0][0][0], 1.)
        self.assertGreater(blocks[1][0][0], 1.)
        self.assertEqual(math.copysign(1, blocks[0][36][0]), -1.)

    def test_truncation_swaps_altered_plan_and_nonfinite_blocks(self):
        models = generated()
        data = payload(models)
        expected = sha256(data).hexdigest()
        for changed in (data[:-1], data+b"\x00", data[:40]+data[1520:]+data[40:1520],
                        payload([m[:, ::-1] for m in models]), data[:200]+b"changed!"+data[208:]):
            with self.assertRaisesRegex(ValueError, "integrity"):
                scalar.decode(changed, expected)
        for changed in (data[:-1], data+b"\x00", b"NEWVERSN"+data[8:], data[:8]+b"X"*32+data[40:],
                        data[:40]+struct.pack("<d", float("nan"))+data[48:],
                        data[:1520]+struct.pack("<d", math.inf)+data[1528:]):
            with self.assertRaises(ValueError):
                decode(changed)
        for bad in (models[:1], (models[0], models[1].T), (models[0].astype("f"), models[1]),
                    (models[0], np.full((37, 5), math.nan))):
            with self.assertRaises(ValueError):
                study.coefficient_bytes(bad)

    def test_unlinked_reload_close_and_cleanup_on_failure(self):
        models = generated()
        first = payload(models)
        seen = []
        read = scalar.reload_descriptor
        with TemporaryDirectory() as root:
            def probe(fd, digest):
                seen.append(fd)
                meta = os.fstat(fd)
                self.assertEqual((meta.st_nlink, meta.st_mode & 0o777, meta.st_size), (0, 0o600, 3000))
                self.assertFalse(os.get_inheritable(fd))
                self.assertEqual(os.pread(fd, 3001, 0), first)
                self.assertEqual(list(Path(root).iterdir()), [])
                return read(fd, digest)

            def broken(fd, digest):
                probe(fd, digest)
                raise OSError("generated failure")

            def signs(fd, digest):
                blocks = np.array(probe(fd, digest))
                blocks[0, 36, 0] = 0.
                return blocks

            for callback, failure in ((probe, None), (broken, OSError), (signs, ValueError)):
                with patch.object(scalar, "reload_descriptor", side_effect=callback):
                    if failure:
                        with self.assertRaises(failure):
                            study.checkpoint(models, root)
                    else:
                        digest, blocks = study.checkpoint(models, root)
                        self.assertEqual(digest, sha256(first).hexdigest())
                        self.assertEqual(blocks, decode(first))
                with self.assertRaises(OSError):
                    os.fstat(seen[-1])
                self.assertFalse(list(Path(root).iterdir()))
            named = Path(root)/"generated"
            named.write_bytes(first)
            named.chmod(0o600)
            with named.open("rb") as f, self.assertRaisesRegex(ValueError, "anonymous"):
                scalar.reload_descriptor(f.fileno(), sha256(first).hexdigest())


class InferenceTests(unittest.TestCase):
    def test_one_hot_intercept_tie_first_class_and_invariance_to_hidden_fields(self):
        study.generated_controls()
        models = generated()
        decoded = decode(payload(models))
        x = np.vstack([np.eye(36), np.zeros((1, 36))])
        expected = np.r_[np.arange(36) % 5, 1]
        for i, row in enumerate(x):
            scores, label = scalar.predict(row.tolist(), decoded[0])
            self.assertEqual(label, expected[i])
            direct = models[0][36]+(models[0][i] if i < 36 else 0)
            np.testing.assert_array_equal(scores, direct)
        for y, mask in ((expected, np.ones(len(x), bool)), (np.zeros(len(x), int), np.zeros(len(x), bool))):
            a, b, spread = study.infer(x, models, decoded)
            np.testing.assert_array_equal(a, expected)
            np.testing.assert_array_equal(b, expected)
            self.assertTrue(0 < spread < 1e-8)
            tables = study.tally(y, mask, a, b)
            self.assertEqual(tables["full"].sum(), 37)
            self.assertEqual(tables["sleepContext"].sum(), mask.sum())
        self.assertEqual(scalar.predict([0.]*36, tuple([(0.,)*5]*37))[1], 0)

    def test_reject_subtolerance_flip_and_detect_independent_score_drift(self):
        first = np.zeros((37, 5))
        second = first.copy()
        second[36, 4] = 1e-11
        x = np.zeros((1, 36))
        with self.assertRaisesRegex(ValueError, "prediction mismatch"):
            study.infer(x, (first, second), decode(payload((first, second))))
        models = (first, first)
        decoded = decode(payload(models))
        for scores, best, reason in [((0., 1e-11, 0., 0., 0.), 1, "decision"),
                                      ((1e-7, 0., 0., 0., 0.), 0, "Score disagreement"),
                                      ((math.inf, 0., 0., 0., 0.), 0, "score paths")]:
            with patch.object(scalar, "predict", return_value=(scores, best)), self.assertRaisesRegex(ValueError, reason):
                study.infer(x, models, decoded)
        with self.assertRaisesRegex(ValueError, "bits"):
            study.infer(x, models, decode(payload((first, second))))

    def test_clock_exclusions_and_feature_count(self):
        models = generated()
        blocks = decode(payload(models))
        x = np.zeros((3, 37))
        x[:, 36] = np.array([.5, 2.5, 5.5])/6
        audit = np.array([6, 1, 1, 1])
        study.check_night(x, audit, 20)
        for bad in (x, x[:, :35], np.full((1, 36), np.nan), np.zeros((1, 36), dtype=np.float32)):
            with self.assertRaises(ValueError):
                study.infer(bad, models, blocks)
        for bad in ([0.]*35, [0.]*37, [float("nan")]*36):
            with self.assertRaises(ValueError):
                scalar.predict(bad, blocks[0])
        for grid in ([0, 2.5, 5.5], [.5, .5, 5.5], [.5, 3.2, 5.5], [.5, 4.5, 1.5], [.5, 2.5, 6.5]):
            x[:, 36] = np.array(grid)/6
            with self.assertRaisesRegex(ValueError, "positions"):
                study.check_night(x, audit, 10)
        with self.assertRaisesRegex(ValueError, "accounting"):
            study.check_night(x, audit, 30)
        with self.assertRaisesRegex(ValueError, "accounting"):
            study.check_night(x, np.array([7, 1, 1, 1]), 0)

    def test_direction_of_confusion_and_both_published_margins(self):
        labels = np.array([0, 0, 1, 2, 3])
        predictions = np.array([0, 3, 2, 3, 4])
        mask = np.array([True, False, True, True, True])
        counts = study.tally(labels, mask, predictions, predictions.copy())
        self.assertEqual(counts["full"][0, 3], 1)
        self.assertEqual(counts["full"][3, 0], 0)
        self.assertEqual(counts["sleepContext"][0, 3], 0)
        with self.assertRaisesRegex(ValueError, "Confusion"):
            study.tally(labels, mask, predictions, predictions[::-1])
        _, target = study.references()
        matrices = {k: np.array(v["models"]["combined"]["confusion"], dtype=np.int64)
                    for k, v in target["scopes"].items()}
        release = study.reconcile(matrices, target)
        self.assertEqual((release["full"]["disagreements"], release["sleepContext"]["disagreements"]),
                         (9650, 9647))
        for scope in study.SCOPES:
            changed = deepcopy(target)
            changed["scopes"][scope]["paired"]["stages"][1]["lost"] += 1
            with self.assertRaisesRegex(ValueError, "margins"):
                study.reconcile(matrices, changed)
            swapped = {**matrices, scope: matrices[scope].T}
            with self.assertRaisesRegex(ValueError, "counts"):
                study.reconcile(swapped, target)


class BoundaryTests(unittest.TestCase):
    def test_end_of_stream_feature_commitment_precedes_any_fit(self):
        # The frozen loader checks the ordered feature digest only after yielding the last night.
        def rows(root, ref):
            yield 0, np.zeros((5, 37)), np.arange(5), np.ones(5, dtype=bool)
            raise ValueError("generated digest mismatch")

        with patch.object(study.linear, "nights", side_effect=rows), patch.object(study.linear, "fit") as solve:
            with self.assertRaisesRegex(ValueError, "generated digest mismatch"):
                study.fit(None, {"SC4001E": {}}, {})
            solve.assert_not_called()

    def test_consume_one_whole_night_at_a_time_and_never_release_partial_support(self):
        opened = []
        model = generated()
        decoded = decode(payload(model))

        def rows(root, pair):
            self.assertEqual(len(pair), 1)
            opened.append(next(iter(pair)))
            x = np.zeros((1, 37))
            x[0, 36] = .5
            yield 0, x, np.array([0]), np.array([True]), np.array([1, 0, 0, 0]), 0
            opened.append("closed")

        with patch.object(study.transfer, "rows", side_effect=rows), patch.object(study, "budget"):
            with self.assertRaisesRegex(ValueError, "Incomplete transfer"):
                study.evaluate(None, {"ST7002J": {}, "ST7001J": {}}, model, decoded, {})
        self.assertEqual(opened, ["ST7001J", "closed", "ST7002J", "closed"])

    def test_cross_study_duplicates_night_slots_and_namespaces(self):
        source, target = slots()
        self.assertEqual(study.inventory_check(source, target), dict(psg=197, annotations=197, distinct=394))
        for kind in ("PSG", "Hypnogram"):
            changed = deepcopy(target)
            changed["ST7001J"][kind] = source["SC4001E"]["PSG"]
            with self.assertRaisesRegex(ValueError, "Repeated"):
                study.inventory_check(source, changed)
        missing = deepcopy(target)
        missing.pop("ST7001J")
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            study.inventory_check(source, missing)
        doubled = deepcopy(source)
        doubled["SC4001F"] = doubled.pop("SC4002E")
        with self.assertRaisesRegex(ValueError, "slots"):
            study.inventory_check(doubled, target)
        target["ST7001J"].pop("PSG")
        with self.assertRaisesRegex(ValueError, "slots"):
            study.inventory_check(source, target)

    def test_reject_nonprivate_or_linked_inputs(self):
        with TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            a, b, scratch, nested, link = [root/key for key in ("a", "b", "tmp", "a/nested", "link")]
            for path in (a, b, scratch, nested):
                path.mkdir(mode=0o700)
            study.directories(a, b, scratch)
            link.symlink_to(a)
            for group in ((a, b, nested), (a, b, a), (link, b, scratch), (a, study.ROOT, scratch)):
                with self.assertRaises(ValueError):
                    study.directories(*group)
            a.chmod(0o755)
            with self.assertRaises(ValueError):
                study.directories(a, b, scratch)
            f = b/"generated"
            f.write_bytes(b"test")
            study.stamp(f, 4)
            with self.assertRaises(ValueError):
                study.stamp(f, 3)
            ref = b/"indirect"
            ref.symlink_to(f)
            with self.assertRaises(ValueError):
                study.stamp(ref, 4)
            os.link(f, b/"other")
            with self.assertRaises(ValueError):
                study.stamp(f, 4)

    def test_public_pins_runtime_and_output_boundary(self):
        self.assertEqual(study.pins(), sha256(Path(study.__file__).read_bytes()).hexdigest())
        for field in ("MANIFEST", "SCALAR_SHA", "PLAN_SHA"):
            with patch.object(study, field, "0"*64), self.assertRaises(ValueError):
                study.pins()
        with patch.dict(os.environ, {"OPENBLAS_NUM_THREADS": "3"}), self.assertRaises(ValueError):
            study.runtime()
        with patch.object(study, "LIMIT_KIB", 1), self.assertRaisesRegex(ValueError, "memory"):
            study.budget()
        for action in ("socket.connect", "subprocess.Popen", "os.system"):
            with self.assertRaises(PermissionError):
                study.offline(action, None)
        with self.assertRaises(ValueError):
            study.encode(dict(value=math.inf))


if __name__ == "__main__":
    unittest.main()
