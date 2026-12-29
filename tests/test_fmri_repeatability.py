"""Independent explicit session comparisons and bounded archive transport checks."""
from hashlib import sha256
import itertools
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import connectome_resume as release
from connectome_sessions import validate_sessions
import fmri_repeatability as repeat
import verify_fmri_repeatability as verify


class SessionComparison(unittest.TestCase):
    def test_blank_singleton_never_qualifies_as_a_repeat_label(self):
        empty = {"sess_name": np.array([])}
        named = {"sess_name": "first"}
        validate_sessions([empty])
        validate_sessions([named, {"sess_name": "second"}])
        for rows in ([], [empty, named], [named, named], [named, {"sess_name": " first "}]):
            with self.assertRaisesRegex(ValueError, "session labels"):
                validate_sessions(rows)

    def test_cross_atlas_matching_rejects_equal_counts_with_changed_sessions(self):
        keys = {("site", i, 0) for i in range(72)} | {("site", i, 1) for i in range(49)}
        other = (keys - {("site", 1, 1)}) | {("site", 1, 2)}
        with patch.object(verify, "_session_index", side_effect=[keys, keys, keys, other]):
            self.assertEqual(verify.matching_sessions(None), 121)
            with self.assertRaisesRegex(ValueError, "Different"):
                verify.matching_sessions(None)

    def test_unequal_sessions_against_explicit_pairs(self):
        rng = np.random.default_rng(38)
        people = [rng.normal(size=(size, 5, 13)) for size in (3, 2, 7, 6, 2, 4)]
        draws = repeat.multiplicities(rng, len(people), 50)
        actual = repeat.errors(people, draws)
        mse = lambda a, b: np.mean((a-b)**2)
        within = [np.mean([mse(a, b) for a, b in itertools.combinations(x, 2)]) for x in people]
        between = {(i, j): np.mean([mse(a, b) for a in people[i] for b in people[j]])
                   for i, j in itertools.combinations(range(len(people)), 2)}
        for idx, weights in enumerate(draws):
            expanded = np.repeat(range(len(people)), weights)
            direct = np.mean([within[i] for i in expanded])
            control = np.mean([between[i, j] for i, j in itertools.combinations(expanded, 2) if i != j])
            np.testing.assert_allclose(actual[:, idx], [direct, control], rtol=0, atol=1e-12)

    def test_contrasts_and_sample_floor(self):
        same = [np.array([[1., -1.], [-1., 1.]]) for _ in range(5)]
        draws = repeat.multiplicities(np.random.default_rng(129), len(same), 10000)
        self.assertTrue(np.all(draws.max(1) < 5))
        self.assertEqual(repeat.report(repeat.errors(same, draws))["contrast"], -1.)
        fixed = [np.full((3, 2), i, dtype=float) for i in range(5)]
        self.assertEqual(repeat.report(repeat.errors(fixed, draws))["contrast"], 1.)
        with self.assertRaisesRegex(ValueError, "Insufficient"):
            repeat.distances(fixed[:4])
        with self.assertRaisesRegex(ValueError, "Undefined"):
            repeat.errors([fixed[0]]*5, draws)
        with self.assertRaisesRegex(ValueError, "distinct"):
            repeat.errors(fixed, np.array([[5, 0, 0, 0, 0]]))

    def test_site_eligibility_and_equal_group_average(self):
        groups = np.repeat(np.arange(4), [6, 7, 5, 3])
        rng = np.random.default_rng(1313)
        data = [rng.normal(size=((2 if i < 16 else 1), 12)) for i in range(len(groups))]
        eeg = {"cohi": [x[:, None, :].repeat(5, axis=1) for x in data]}
        with patch.object(repeat, "session_cohort", return_value=(groups, eeg, data, sum(map(len, data)))):
            summary = repeat.analyze(None, "desikan")
        entries = list(summary["groups"].values())
        self.assertEqual([e["eligible"] for e in entries], [True, True, False, False])
        self.assertNotIn("fmri", entries[2])
        combined = summary["equalEligibleGroupWeights"]["fmri"]
        for field in ("withinMse", "betweenMse"):
            self.assertAlmostEqual(combined[field], np.mean([r["fmri"][field] for r in entries[:2]]))
        self.assertAlmostEqual(combined["contrast"], 1-combined["withinMse"]/combined["betweenMse"])
        self.assertAlmostEqual(combined["contrast"],
                               summary["equalEligibleGroupWeights"]["eegImaginaryCoherency"]["contrast"])


class PinnedRangeIntake(unittest.TestCase):
    def test_assemble_short_final_chunk_and_refuse_changed_hash(self):
        raw = b"test sample"
        pins = {"name.zip": {"bytes": len(raw), "sha256": sha256(raw).hexdigest()}}
        with patch.object(release, "manifest", return_value=pins), \
                patch.object(release, "_part", side_effect=lambda url, a, b, total: raw[a:b]):
            self.assertEqual(release.ranged("name.zip", chunk=4), raw)
            pins["name.zip"]["sha256"] = "0"*64
            with self.assertRaisesRegex(ValueError, "verification"):
                release.ranged("name.zip", chunk=4)

    def test_resume_reuses_intervals_and_checks_complete_archive(self):
        raw = b"abcdefgh"
        digest = sha256(raw).hexdigest()
        pins = {"name.zip": {"bytes": len(raw), "sha256": digest}}
        with tempfile.TemporaryDirectory() as tmp, patch.object(release, "manifest", return_value=pins):
            root = Path(tmp)
            cache = root/("."+digest+".parts")
            cache.mkdir(mode=0o700)
            (cache/"0-4").write_bytes(raw[:4])
            with patch.object(release, "_part", return_value=raw[4:]) as fetch:
                self.assertEqual(release.ranged("name.zip", chunk=4, directory=root), raw)
                fetch.assert_called_once_with(release.BASE+"name.zip", 4, 8, 8)
            self.assertFalse(cache.exists())
            cache.mkdir(mode=0o700)
            (cache/"0-4").write_bytes(b"oops")
            with patch.object(release, "_part", return_value=raw[4:]):
                with self.assertRaisesRegex(ValueError, "verification"):
                    release.ranged("name.zip", chunk=4, directory=root)
            self.assertFalse((root/"name.zip").exists())

    def test_incomplete_stream_is_retried_as_an_entire_range(self):
        with patch.object(release, "build_opener") as opener, patch.object(release, "sleep") as pause:
            response = opener.return_value.open.return_value.__enter__.return_value
            response.status = 206
            response.getheader.side_effect = {"Content-Range": "bytes 0-2/6"}.get
            response.read.side_effect = [release.IncompleteRead(b"a", 2), b"abc"]
            self.assertEqual(release._part(release.BASE+"test.zip", 0, 3, 6), b"abc")
            pause.assert_called_once_with(2)

    def test_reject_invalid_intervals_and_lengths(self):
        with patch.object(release, "build_opener") as opener:
            response = opener.return_value.open.return_value.__enter__.return_value
            response.status = 206
            headers = {"Content-Range": "bytes 3-5/9"}
            response.getheader.side_effect = headers.get
            response.read.return_value = b"abc"
            read = lambda: release._part(release.BASE+"test.zip", 3, 6, 9)
            self.assertEqual(read(), b"abc")
            self.assertEqual(opener.return_value.open.call_args.args[0].get_header("Range"), "bytes=3-5")
            response.read.return_value = b"ab"
            with self.assertRaisesRegex(ValueError, "interval"):
                read()
            headers["Content-Range"] = "bytes 0-2/9"
            with self.assertRaisesRegex(ValueError, "range"):
                read()
            response.status = 200
            with self.assertRaisesRegex(ValueError, "range"):
                read()
