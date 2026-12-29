"""Generated, disposable local Git trees. Never check out or run the archived scripts."""
from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import qualification_snapshot as audit


EXAMPLE = '''raise RuntimeError("archived code should never be imported")
class Demo(unittest.TestCase):
    def test_local(self): pass
    @unittest.skipUnless(os.getenv("CHB_ANNOTATIONS_DIR"),"generated")
    def test_optional(self): pass
'''


class Snapshot(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.command("init", "-q")
        for name in ("tests", "scripts", "integrations/demo", ".github/workflows"):
            (self.root/name).mkdir(parents=True)
        self.case = self.root/"tests/test_demo.py"
        self.case.write_text(EXAMPLE)
        (self.root/"tests/test_tiny_encoder.py").write_text(
            "import torch\nclass E(unittest.TestCase):\n    def test_encoder(self): pass\n")
        (self.root/"tests/example-browser.py").write_text("raise RuntimeError()")
        (self.root/"tests/phantom-review-browser.py").write_text('data = os.environ["PHANTOM_NPZ"]')
        (self.root/"tests/demo.test.mjs").write_text("throw new Error()")
        (self.root/"integrations/demo/module.test.mjs").write_text("throw new Error()")
        (self.root/"package.json").write_text(json.dumps(
            {"scripts":{"test":"node --test tests/*.test.mjs integrations/*/*.test.mjs"}}))
        self.workflow = self.root/".github/workflows/ci.yml"
        self.workflow.write_text("name: Generated\n")
        for runner in ("qualification.py", "private_qualification.py", "qualification_snapshot.py"):
            (self.root/"scripts"/runner).write_text("raise RuntimeError('Never import')\n")
        self.commit = self.save()

    def command(self, *args):
        return audit.git(self.root, "-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                         "-c", "core.hooksPath=/dev/null", *args)

    def save(self):
        self.command("add", "--", ".")
        self.command("commit", "-q", "-m", "Generated fixture")
        return self.command("rev-parse", "HEAD").decode().strip()

    def test_explicit_git_identity_and_checkout_drift(self):
        report = audit.snapshot(self.root, self.commit, checkout=True)
        self.assertEqual(report["pythonMethods"], {"declared":3, "routine":2, "optional":1})
        self.assertEqual(report["groupFiles"], {"python":1, "encoder":1, "external":1, "node":2, "browser":1})
        self.assertEqual(report["testsRun"], 0)
        self.assertIsNone(report["verifiedSelection"])
        self.assertTrue(report["checkoutCompared"])
        self.assertFalse(report["scannerMatchesCommit"])
        self.assertNotIn(str(self.root), json.dumps(report))
        self.case.write_text(EXAMPLE+"\n")
        self.assertEqual(audit.snapshot(self.root, self.commit)["inventorySha256"], report["inventorySha256"])
        with self.assertRaises(ValueError):
            audit.snapshot(self.root, self.commit, checkout=True)
        self.case.write_text(EXAMPLE)
        (self.root/"tests/new-browser.py").write_text("raise RuntimeError()")
        with self.assertRaises(ValueError):
            audit.snapshot(self.root, self.commit, checkout=True)

    def test_workflow_drift_changes_fingerprint_without_changing_method_counts(self):
        initial = audit.snapshot(self.root, self.commit)
        self.workflow.write_text("name: Another\n")
        changed = self.save()
        self.assertNotEqual(self.commit, changed)
        later = audit.snapshot(self.root, changed)
        self.assertEqual(initial["pythonMethods"], later["pythonMethods"])
        self.assertEqual(initial["identity"]["discoverySha256"], later["identity"]["discoverySha256"])
        self.assertNotEqual(initial["identity"]["filesSha256"], later["identity"]["filesSha256"])
        self.assertNotEqual(initial["inventorySha256"], later["inventorySha256"])
        self.assertEqual(initial, audit.snapshot(self.root, self.commit))
        with self.assertRaises(ValueError):
            audit.snapshot(self.root, self.commit, checkout=True)

    def test_archived_selection_checks_runner_test_method_and_profile(self):
        def filehash(path):
            return sha256((self.root/path).read_bytes()).hexdigest()
        original = dict(schema="cerebro-private-selection-v1", runnerSha256=filehash("scripts/private_qualification.py"),
                        discoverySha256=filehash("scripts/qualification.py"),
                        methods=[dict(suite="test_demo", method="test_demo.Demo.test_optional",
                                      inputs=["CHB_ANNOTATIONS_DIR"], runtime="encoder", node=False,
                                      testSha256=filehash("tests/test_demo.py"))])
        def verify(record):
            return audit.snapshot(self.root, self.commit,
                                  dict(selection=record, selectionSha256=audit.digest(record)))
        result = verify(original)
        self.assertEqual(result["verifiedSelection"]["selectionSha256"], audit.digest(original))
        public = ("tests/test_demo.py", "scripts/qualification.py", "scripts/private_qualification.py")
        self.assertEqual(result["verifiedSelection"]["fileSha256"], {path:filehash(path) for path in public})
        self.workflow.write_text("name: Combined release\n")
        later = self.save()
        combined = audit.snapshot(self.root, later, dict(selection=original, selectionSha256=audit.digest(original)))
        self.assertNotEqual(combined["inventorySha256"], result["inventorySha256"])
        self.assertEqual(combined["verifiedSelection"], result["verifiedSelection"])
        for fake in (dict(original, runnerSha256="a"*64),
                     dict(original, methods=original["methods"]*2),
                     dict(original, methods=[dict(original["methods"][0], runtime="regression")]),
                     dict(original, methods=[dict(original["methods"][0], node=0)])):
            with self.assertRaises(ValueError):
                verify(fake)

    def test_snapshot_rejects_links_and_branches(self):
        for name in ("HEAD", "main", self.commit[:7], "../private", "--help"):
            with self.assertRaises(ValueError):
                audit.snapshot(self.root, name)
        (self.root/"tests/demo-link.py").symlink_to(self.case)
        with self.assertRaises(ValueError):
            audit.snapshot(self.root, self.save())

    def test_matching_scanner_and_explicit_inventory(self):
        for name in audit.RUNNERS:
            (self.root/name).write_bytes((audit.HERE/Path(name).name).read_bytes())
        commit = self.save()
        report = audit.snapshot(self.root, commit, checkout=True)
        self.assertTrue(report["scannerMatchesCommit"])
        for expected, code in [(report["inventorySha256"], 0), ("0"*64, 1)]:
            result = io.StringIO()
            with patch.object(audit, "HERE", self.root/"scripts"), redirect_stdout(result):
                self.assertEqual(audit.main(["--commit", commit, "--check-checkout",
                                             "--expect-inventory", expected]), code)
            self.assertEqual(json.loads(result.getvalue()), report if not code else {"status":"inventory-unverified"})

    def test_oversize_and_duplicate_selection_inputs_are_rejected_without_echo(self):
        candidate = self.root/"generated.json"
        candidate.write_text('{"key":1,"key":2}')
        with self.assertRaises(ValueError):
            audit.load_json(candidate)
        candidate.write_text(" "*1024)
        with patch.object(audit, "MIB", 16), self.assertRaises(ValueError):
            audit.load_json(candidate)
        for args in (["--commit", "/private-path"], ["--unexpected=/private-path"],
                     ["--commit", self.commit, "--expect-inventory", "private-value"]):
            result = io.StringIO()
            with patch.object(audit, "HERE", self.root/"scripts"), redirect_stderr(result), redirect_stdout(result):
                self.assertEqual(audit.main(args), 1)
            self.assertEqual(json.loads(result.getvalue()), {"status":"inventory-unverified"})

    def test_source_comparison_does_not_create_an_earlier_selection_digest(self):
        names = ("tests/test_demo.py", "scripts/qualification.py", "scripts/private_qualification.py")
        files = {name:dict(sha256=sha256((self.root/name).read_bytes()).hexdigest(),
                           gitBlob=self.command("rev-parse", self.commit+":"+name).decode().strip()) for name in names}
        self.workflow.write_text("name: Public combined\n")
        later = self.save()
        row = dict(localCommit=self.commit, githubCommit=later, selectionSha256=None, files=files)
        manifest = dict(schema="cerebro-qualification-sources-v1", comparisons=[row])
        for commit in (self.commit, later):
            result = audit.snapshot(self.root, commit, sources=manifest)
            self.assertEqual(result["verifiedSources"]["files"], 3)
            self.assertIsNone(result["verifiedSelection"])
        for altered in ([row, row], [dict(row, files={})], [dict(row, selectionSha256="1"*64)],
                        [dict(row, files={**files, names[0]:dict(files[names[0]], gitBlob="0"*40)})]):
            with self.assertRaises(ValueError):
                audit.snapshot(self.root, self.commit, sources=dict(manifest, comparisons=altered))

    def test_reviewed_sources_reconcile_with_retained_reports_without_git_history(self):
        docs = Path(__file__).resolve().parents[1]/"docs"
        manifest = docs/"QUALIFICATION-SOURCES.json"
        self.assertEqual(sha256(manifest.read_bytes()).hexdigest(),
                         "36cc21b6486d185cf6aef9d6fa4f9d1d866d06602c5529b20975a9bbc9d5a90c")
        sources = audit.load_json(manifest)
        self.assertEqual(len(sources["comparisons"]), 3)
        for row, count in zip(sources["comparisons"], (17, 3, 2)):
            report = audit.load_json(docs/f"PRIVATE-QUALIFICATION-{count}.json")
            self.assertEqual(row["selectionSha256"], report.get("selectionSha256"))
            expected = {"scripts/private_qualification.py", "scripts/qualification.py"}
            expected.update("tests/"+m["suite"]+".py" for m in report["methods"])
            self.assertEqual(set(row["files"]), expected)
            if count == 17:
                self.assertIsNone(row["selectionSha256"])
                continue
            selection = audit.load_json(docs/f"PRIVATE-SELECTION-{count}.json")["selection"]
            hashes = {"scripts/private_qualification.py":selection["runnerSha256"],
                      "scripts/qualification.py":selection["discoverySha256"]}
            hashes.update({"tests/"+m["suite"]+".py":m["testSha256"] for m in selection["methods"]})
            self.assertEqual(hashes, {path:info["sha256"] for path, info in row["files"].items()})


if __name__ == "__main__":
    unittest.main()
