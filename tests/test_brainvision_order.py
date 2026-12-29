"""No network. Set DS004148_ORDER_METADATA to a local clone containing both release tags."""
import io
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import brainvision_order as order


def fixture():
    fields = [f"{order.CODES[t]}_order_{s}" for s in order.SESSIONS for t in order.TASKS]
    levels = dict.fromkeys("12345", "description")
    dictionary = {field: {"Levels": levels} for field in fields}
    dictionary["sex"] = {"Levels": {"f": "female", "m": "male"}}
    dictionary["age"] = {"Units": "years old"}
    tsv = io.StringIO()
    tsv.write("\t".join(["participant_id", "sex", "age", *fields]) + "\n")
    for p in ["sub-A", "sub-B"]:
        tsv.write("\t".join([p, "f", "20", *(["2","1","5","4","3"] * 3)]) + "\n")
    return tsv.getvalue().encode(), dictionary, {"sub-A", "sub-B"}


class RecordingOrderTests(unittest.TestCase):
    def test_source_join_and_permutations(self):
        tsv, dictionary, people = fixture()
        rows = order.participants(tsv, dictionary, people)
        self.assertEqual(order.distribution(rows.values(), "eyesclosed"), [0, 6, 0, 0, 0])
        self.assertEqual(order.distribution(rows.values(), "eyesopen", ["session2"]), [2, 0, 0, 0, 0])
        for invalid in [
            tsv.replace(b"sub-A", b"sub-B"), tsv.replace(b"sub-B", b"sub-C"),
            tsv.replace(b"2\t1", b"1\t1"), tsv.replace(b"2\t1", b"2\t6"),
            tsv.replace(b"2\t1", b"2\tn/a"), tsv.replace(b"20", b"n/a"),
            tsv.replace(b"\tf\t", b"\t?\t"), tsv.replace(b"EO_order_session1", b"EC_order_session1"),
            tsv.splitlines(keepends=True)[0],
        ]:
            with self.assertRaises(ValueError):
                order.participants(invalid, dictionary, people)
        with self.assertRaises(ValueError):
            order.participants(tsv, dictionary | {"EC_order_session1": {"Levels": {}}}, people)
        with self.assertRaises(ValueError):
            order.demographics(list(rows.values()))

    def test_out_of_person_votes_and_ties(self):
        def example(first, third):
            return {"order": {(s,t):rank for s, ranks in [("session1", first), ("session3", third)]
                              for t, rank in zip(("a","b"), ranks)}}
        tasks = ("a", "b")
        # Different people, opposite order. Including self in the vote would tie all four predictions.
        rows = [example([2,1], [1,2]), example([1,2], [2,1])]
        self.assertEqual(order.position_control(rows, tasks, "session3"), dict(correct=0, ties=0, trials=4))
        self.assertEqual(order.position_control(rows, tasks, "session1"), dict(correct=4, ties=0, trials=4))
        rows[1] = example([3,4], [3,4])
        self.assertEqual(order.position_control(rows, tasks, "session1"), dict(correct=0, ties=4, trials=4))
        with self.assertRaises(ValueError):
            order.position_control(rows, tasks, "session2")

    def test_reject_unrecognized_followup(self):
        with patch.object(order, "safe_git", return_value=b"f"*40):
            with self.assertRaises(ValueError):
                order.compare_versions(Path("."))
        with patch.object(order, "safe_git", side_effect=[order.FOLLOWUP.encode(), b"changed\0"]):
            with self.assertRaises(ValueError):
                order.compare_versions(Path("."))

    @unittest.skipUnless(os.getenv("DS004148_ORDER_METADATA"), "both ds004148 tags required")
    def test_real_metadata_reproduces_module(self):
        actual = order.module(order.audit(Path(os.environ["DS004148_ORDER_METADATA"])))
        self.assertEqual(actual, (order.LIB / "brainvision-order.mjs").read_text())
        for private in ("sub-", "participant_id", "EO_order_session", "KSS", "PANAS", "Mini_Item"):
            self.assertNotIn(private, actual)
