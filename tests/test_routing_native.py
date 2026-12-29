"""No recordings or pretrained models enter these tests."""
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import routing_native as study


def mock_source(i, run):
    return SimpleNamespace(shape=(10, (128 if i <= 3 else 160)*17)), f"{i}/{run}"


class Native(unittest.TestCase):
    def test_original_and_amended_inputs_pinned(self):
        self.assertEqual(len(study.frozen()), 10)
        self.assertNotEqual(study.PLAN, study.v1.PLAN)
        self.assertEqual(study.preflight(mock_source), {"128": 3, "160": 106})

    def test_one_wrong_donor_or_duplicate_blocks_all_scoring(self):
        def changed(i, run):
            return mock_source(109 if i == 1 and run == "07" else i, run)
        with self.assertRaisesRegex(ValueError, "Incompatible native rates"):
            study.preflight(changed)
        with self.assertRaisesRegex(ValueError, "Duplicate source"):
            study.preflight(lambda i, run: mock_source(i, "07"))
        with self.assertRaisesRegex(ValueError, "Unexpected rate groups"):
            study.preflight(lambda i, run: mock_source(i+1, run))
        with self.assertRaisesRegex(ValueError, "Invalid source window"):
            study.preflight(lambda i, run: (SimpleNamespace(shape=(10, 2719)), str(i)))


if __name__ == "__main__":
    unittest.main()
