"""Generated identifier sets only. No actual checkpoint or source data."""
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import check_exposure as parent
import exposure_stream as stream


def pin(data):
    return sha256(data).hexdigest()


def token(s):
    return pin(s.encode())


class ExposureStream(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()/"bundle"
        self.scratch = self.base.parent/"scratch"
        for d in self.base, self.scratch:
            d.mkdir(mode=0o700)
        self.spec = dict(schema="cerebro-exposure-bundle-v1",
                         checkpointSha256=self.write("checkpoint.bin", b"generated model"),
                         protocolSha256=self.write("protocol", b"generated design"))
        self.add("training", [("x", "a"), ("y", "a")])
        self.add("evaluation", [("z", "b")])
        self.add("pretraining", [("w", "c")])

    def write(self, name, data):
        p = self.base/name
        p.write_bytes(data)
        p.chmod(0o600)
        return pin(data)

    def add(self, role, rows, ns="namespace", coverage="complete"):
        raw = b"".join(sorted(f"{token(r)}\t{token(p)}\n".encode() for r, p in rows))
        self.spec[role] = dict(role=role, namespace=token(ns), coverage=coverage, records=len(rows),
                               sha256=self.write(role+".tsv", raw))

    def save(self):
        return self.write("review.json", json.dumps(self.spec).encode())

    def execute(self):
        result = stream.run(self.base, self.scratch, self.save())
        self.assertEqual([], list(self.scratch.iterdir()))
        return result

    def cli(self, digest):
        return subprocess.run([sys.executable, "-I", "-B", str(ROOT/"scripts"/"exposure_stream.py"),
                               str(self.base), str(self.scratch), digest], capture_output=True, timeout=20)

    def test_equivalence_with_original_set_logic(self):
        for ns in ("namespace", "other"):
            for coverage in ("complete", "partial"):
                for row in (("z", "b"), ("w", "d"), ("q", "b"), ("z", "c")):
                    self.add("pretraining", [row], ns, coverage)
                    report = self.execute()
                    groups = [(token(ns), coverage, {row[1]}, {row[0]}),
                              (token("namespace"), "complete", {"b"}, {"z"})]
                    self.assertEqual(report["pretraining"], parent.overlap(*groups))
                    self.assertEqual(report["requiresReview"], report["pretraining"]["status"] != "noListedOverlap")
                    self.assertFalse(report["authorized"] or report["identityVerified"])

    def test_missing_checkpoint_inventory_holds_even_with_clean_training(self):
        self.spec["pretraining"] = None
        (self.base/"pretraining.tsv").unlink()
        s = self.execute()
        self.assertEqual(s["pretrainingCoverage"], "missing")
        self.assertEqual(s["pretraining"], dict(status="unresolved", people="unknown", recordings="unknown"))
        self.assertTrue(s["requiresReview"])

    def test_duplicates_order_and_invalid_opaque_tokens(self):
        r, p = token("r"), token("p")
        rows = sorted([f"{r}\t{p}\n".encode(), f"{p}\t{r}\n".encode()])
        for raw in [rows[0]*2, rows[1]+rows[0], f"{r}\t{r}\n".encode(), rows[0].replace(b"\t", b" "),
                    rows[0].upper(), f"{r}\t{'0'*64}\n".encode(), rows[0]+b"x"]:
            self.spec["training"].update(records=max(1, len(raw)//130), sha256=self.write("training.tsv", raw))
            with self.assertRaises(ValueError):
                self.execute()
            self.assertFalse(list(self.scratch.iterdir()))

    def test_no_early_exit_if_overlap_and_trailing_data_drift(self):
        self.add("training", [("z", "b")])
        self.assertTrue(self.execute()["requiresReview"])
        self.spec["training"]["sha256"] = token("stale")
        with self.assertRaises(ValueError):
            self.execute()

    def test_private_files_required_and_only_recognized_inputs(self):
        secret = self.base/"evaluation.tsv"
        secret.chmod(0o644)
        with self.assertRaises(ValueError):
            self.execute()
        secret.chmod(0o600)
        os.link(secret, self.scratch/"other")
        with self.assertRaises(ValueError):
            self.execute()
        (self.scratch/"other").unlink()
        self.write("unrecognized", b"private")
        with self.assertRaises(ValueError):
            self.execute()
        (self.base/"unrecognized").unlink()
        secret.rename(self.scratch/"elsewhere")
        secret.symlink_to(self.scratch/"elsewhere")
        with self.assertRaises(ValueError):
            self.execute()

    def test_storage_guard_and_size_rejection_before_index(self):
        with patch.object(stream.shutil, "disk_usage", return_value=SimpleNamespace(free=stream.RESERVE)):
            with self.assertRaises(ValueError):
                self.execute()
        self.assertFalse(list(self.scratch.iterdir()))
        for field, value in [("records", True), ("records", 0), ("records", stream.MAX_ROWS+1),
                             ("records", 3), ("role", "training"), ("coverage", "partial")]:
            with self.subTest(field=field, value=value):
                self.add("evaluation", [("z", "b")])
                self.spec["evaluation"][field] = value
                with self.assertRaises(ValueError):
                    self.execute()

    def test_duplicate_fields_rejected_even_if_pinned(self):
        data = json.dumps(self.spec).replace("{", '{"schema":"prior",', 1).encode()
        with self.assertRaises(ValueError):
            stream.run(self.base, self.scratch, self.write("review.json", data))

    def test_multiple_evaluation_batches_with_repeating_people_and_late_match(self):
        self.add("evaluation", [(str(i), "repeat"+str(i%17)) for i in range(4101)])
        self.add("training", [("unseen", "repeat14")])
        self.add("pretraining", [("4098", "unlinked")], "other")
        report = self.execute()
        self.assertEqual(report["probe"], dict(status="overlap", people="present", recordings="noneListed"))
        self.assertEqual(report["pretraining"], dict(status="overlap", people="unknown", recordings="present"))

    def test_cli_status_and_privacy(self):
        pin1 = self.save()
        done = self.cli(pin1)
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(json.loads(done.stdout), self.execute())
        self.add("training", [("x", "b")])
        flagged = self.cli(self.save())
        self.assertEqual(flagged.returncode, 1)
        self.assertEqual(json.loads(flagged.stdout)["probe"]["status"], "overlap")
        stale = self.cli(pin1)
        self.assertEqual(stale.returncode, 2)
        self.assertFalse(stale.stdout)
        self.write("checkpoint.bin", b"changed model")
        mismatch = self.cli(self.save())
        self.assertEqual(mismatch.returncode, 2)
        self.assertFalse(mismatch.stdout)
        for item in (done, flagged, stale, mismatch):
            for private in (pin1, str(self.base), self.spec["checkpointSha256"], token("b"), "evaluation.tsv"):
                self.assertNotIn(private.encode(), item.stdout+item.stderr)


if __name__ == "__main__":
    unittest.main()
