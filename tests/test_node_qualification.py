"""Tiny synthetic node:test suites and inert settings. No service, real recording or browser."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import node_qualification as n
import test_qualification_resume as generated

ledger = n.ledger

TAP = b"""TAP version 13
# done
# Subtest: outer
    # Subtest: child
    ok 1 - child
      ---
      duration_ms: 0.78
      type: 'test'
      ...
    1..1
ok 1 - outer
  ---
  duration_ms: 2.0
  type: 'suite'
  ...
1..1
# tests 1
# suites 1
# pass 1
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5.35
"""

SAMPLE = """import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
const has = name => existsSync(process.env.HOME+'/'+name);
if (has('exit')) process.exit(0);
describe('private-marker', () => {
  test('first', { skip: has('skip') }, () => {
    for (const name of ['PGPASSWORD','DATABASE_URL','POSTGRES_TEST_BIN','CEREBRO_STATIC_REHEARSAL',
      'PHANTOM_NPZ','FMRI_REPEAT_PRIVATE','CHB_ANNOTATIONS_DIR','NODE_OPTIONS']) {
      assert.equal(process.env[name], undefined);
    }
    assert.equal(process.env.OPENBLAS_NUM_THREADS, '1');
    assert.equal(has('fail'), false, 'private-marker');
  });
  test('second',()=>{});
});
"""


class Tap(unittest.TestCase):
    def test_nested_control_marker_and_counters(self):
        data = n.tap.parse(TAP, "done", ["outer"])
        self.assertEqual((data["tests"], data["suites"]), (1,1))
        self.assertNotIn("child", json.dumps(data))
        for label in ("child", "absent"):
            with self.assertRaises(ValueError):
                n.tap.parse(TAP, "done", [label])

    def test_missing_duplicate_truncated_and_inconsistent_tap(self):
        for original, changed in ((b"# done", b""), (b"# done", b"# done\n# done"),
                                  (b"# done", b"Bail out!"), (b"# tests 1", b"# tests 0"),
                                  (b"# suites 1", b"# suites 0"), (b"# pass 1", b"# pass 2"),
                                  (b"# fail 0", b"# fail 1"), (b"# skipped 0", b"# skipped 1"),
                                  (b"# cancelled 0", b"# cancelled 1"), (b"# todo 0", b"# todo 1"),
                                  (b"ok 1 - outer", b"not ok 1 - outer"),
                                  (b"ok 1 - child", b"ok 1 - child # SKIP"),
                                  (b"ok 1 - child", b"ok 1 - child # todo incomplete"),
                                  (b"ok 1 - child", b"ok 2 - child"),
                                  (b"1..1", b"1..2"), (b"    1..1", b""),
                                  (b"# done", b"# skipped 2\n# done"),
                                  (b"duration_ms: 0.78", b"duration_ms: NaN")):
            with self.subTest(original=original, changed=changed), self.assertRaises(ValueError):
                n.tap.parse(TAP.replace(original, changed), "done")
        for broken in (b"", TAP[:-2], TAP+TAP, TAP+b"extra\n", b"\xff"+TAP, b"x"*n.tap.LIMIT+TAP):
            with self.assertRaises(ValueError):
                n.tap.parse(broken, "done")

    def test_real_node_runner_empty_early_exit_and_todo_are_not_passes(self):
        with TemporaryDirectory() as base:
            root = Path(base).resolve()
            folder = root/"state"
            folder.mkdir(mode=0o700)
            test = root/"generated.test.mjs"
            with ledger.private(folder) as fd:
                for body in ("", "process.exit(0)", "test.todo('deferred')", "test.skip('missing',()=>{})"):
                    test.write_text("import test from 'node:test';"+body)
                    status, proof = n.tap.invoke(fd, root, shutil.which("node"), test.name,
                                                 {"UV_THREADPOOL_SIZE":"1"}, 64, 30, ())
                    self.assertNotEqual(status, "passed")
                    self.assertIsNone(proof)


class History(unittest.TestCase):
    def test_missing_test_proof_blocked_index_duplicate_and_changed_history(self):
        binding = {"schema":n.SCHEMA}
        proof = n.tap.parse(TAP, "done")
        def chain(events):
            state = dict(events=events, binding=binding, head=ledger.digest(binding))
            for item in events:
                state["head"] = ledger.digest([state["head"],item])
            return state
        claim = dict(at=1,suite=0)
        good = n.finish("passed", 8, proof)
        for events in ([claim,good,claim], [claim,n.finish("passed",7)],
                       [claim,n.finish("passed",7,dict(proof,tests=True))],
                       [claim,n.finish("failed",1,proof)], [claim,n.finish("skipped",8)],
                       [claim,n.finish("passed",None,proof)], [dict(at=1,suite=1)]):
            with self.assertRaises(ValueError):
                n.validate(chain(events), binding, 2, {1}, None)
        state = chain([claim,good])
        state["events"][1]["tap"]["tests"] += 1
        with self.assertRaises(ValueError):
            n.validate(state, binding, 2, {1}, None)

    def test_disposable_driver_inventory_uses_parent_and_locked_version(self):
        with TemporaryDirectory() as base:
            root = Path(base).resolve()/"source"
            driver = root.parent/"node_modules/pg"
            driver.mkdir(parents=True)
            root.mkdir()
            (root/"package-lock.json").write_text('{"packages":{"node_modules/pg":{"version":"1"}}}')
            file = driver/"package.json"
            file.write_text('{"version":"1"}')
            first = n.dependencies(root, {})
            (driver/"dummy").write_text("changed")
            self.assertNotEqual(first, n.dependencies(root, {}))
            file.write_text('{"version":"2"}')
            with self.assertRaises(ValueError):
                n.dependencies(root, {})


class Operator(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        f = cls.f = generated.Resume()
        f.setUp()
        cls.addClassCleanup(f.doCleanups)
        (f.bin/"node").unlink()
        (f.bin/"node").symlink_to(Path(shutil.which("node")).resolve())
        (f.repo/"tests/local.test.mjs").write_text(SAMPLE)
        (f.repo/"integrations/tiny/demo.test.mjs").write_text("import test from 'node:test';test('third',()=>{})")
        f.freeze()
        # Isolate the metadata probe from any scientific installations.
        env = f.home/"env"
        (env/"bin").mkdir(parents=True)
        cls.python = env/"bin/python"
        cls.python.symlink_to(Path(sys.executable).resolve())
        (env/"pyvenv.cfg").write_text(f"home = {cls.python.resolve().parent}\ninclude-system-site-packages = false\n")
        f.env.update(POSTGRES_TEST_BIN="private-marker", CEREBRO_STATIC_REHEARSAL="1", PHANTOM_NPZ="private-marker",
                     PGPASSWORD="private-marker", DATABASE_URL="private-marker", NODE_OPTIONS="--invalid",
                     FMRI_REPEAT_PRIVATE="private-marker", LC_ALL="C.UTF-8")

    def setUp(self):
        work = TemporaryDirectory(dir=self.f.home)
        self.addCleanup(work.cleanup)
        self.folder = Path(work.name)
        self.source = self.f.archive
        self.commit, self.tree = self.f.commit, self.f.tree

    def command(self, status, action, *args, head=None):
        cmd = [str(self.python), "-I", "-B", str(n.HERE/"node_qualification.py"), action, str(self.source)]
        if action != "preview":
            cmd.append(str(self.folder))
        cmd.extend(["--archive", "--commit", self.commit, "--tree", self.tree, "--heap-mib", "64", *args])
        if head:
            cmd.extend(["--checkpoint-sha256", head])
        proc = subprocess.run(cmd, capture_output=True, text=True, env=self.f.env, cwd=self.f.home, timeout=60)
        self.assertEqual(proc.stderr, "")
        for private in ("private-marker", str(self.f.home), ".test.mjs", "node_modules", "PGPASSWORD"):
            self.assertNotIn(private, proc.stdout)
        result = json.loads(proc.stdout)
        self.assertEqual(result["status"], status, result)
        self.assertEqual(proc.returncode, {"preview":0, "complete":0, "paused":2}.get(status,1))
        self.assertFalse(result["releaseApproved"])
        return result

    def test_batches_preserve_denominator_and_require_exact_verify_head(self):
        preview = self.command("preview", "preview", "--only", "tests/local.test.mjs")
        self.assertFalse(list(self.folder.iterdir()))
        self.assertEqual((preview["selectedFiles"], preview["files"]), (1,2))
        a = self.command("paused", "start", "--only", "tests/local.test.mjs")
        self.assertEqual(a["initialCheckpointSha256"], preview["initialCheckpointSha256"])
        self.assertEqual((a["creditedFiles"],a["creditedTests"],a["creditedSuites"]), (1,2,1))
        b = self.command("complete", "resume", head=a["checkpointSha256"])
        self.assertTrue(b["cleanFirstPass"])
        self.assertEqual((b["creditedFiles"],b["creditedTests"]), (2,3))
        self.command("hold", "verify", head=a["checkpointSha256"])
        c = self.command("complete", "verify", head=b["checkpointSha256"])
        self.assertEqual(c["attemptsThisInvocation"],0)
        self.assertNotIn("private-marker",(self.folder/ledger.STATE).read_text())

    def test_skip_failure_pending_recovery_and_no_duplicate_credit(self):
        head = None
        for label in ("skip", "fail"):
            signal = self.f.home/label
            signal.touch()
            try:
                report = self.command("failed", "resume" if head else "start", head=head)
            finally:
                signal.unlink()
            self.assertEqual(report["creditedFiles"],1)
            head = report["checkpointSha256"]
        with ledger.private(self.folder) as fd:
            state = ledger.read(fd)
            ledger.save(fd, state, dict(at=100, suite=0))
            pending = state["head"]
        partial = self.command("paused", "verify", head=pending)
        self.assertEqual(partial["pending"], 1)
        final = self.command("complete", "resume", head=head)
        self.assertEqual(final["outcomes"], {"passed":2,"invalid-tap":1,"failed":1,"interrupted":1})
        self.assertEqual((final["attempts"],final["retries"]), (5,3))
        self.assertEqual(final["untimedAttempts"], 1)
        self.assertFalse(final["cleanFirstPass"])

    def test_resource_pause_source_drift_and_unrecognized_selection_fail_closed(self):
        self.command("hold","start","--only","tests/unknown.test.mjs")
        self.command("hold","start","--postgres-tcp")
        self.command("hold","start","--static-rehearsal")
        self.command("hold","start","--walking-npz",str(self.source/"README.md"))
        stalled = self.command("paused","start","--min-available-mib",str(2**60))
        self.assertEqual(stalled["reason"],"memory-floor")
        self.assertEqual(stalled["attempts"],0)
        self.command("hold","resume",head="0"*64)
        self.tree = "a"*40
        self.command("hold","verify",head=stalled["checkpointSha256"])

    def test_inherited_fixture_flags_cannot_start_any_blocked_group(self):
        release = generated.Resume()
        release.setUp()
        self.addCleanup(release.doCleanups)
        gated = ["tests/"+name+".test.mjs" for name in ("accounts","offline-install","phantom-shift","phantom-steps")]
        for path in gated:
            (release.repo/path).write_text("throw Error('must never execute')")
        release.freeze()
        self.source, self.commit, self.tree = release.archive, release.commit, release.tree
        report = self.command("paused", "start", "--only", *gated)
        self.assertEqual(report["reason"], "missing-prerequisites")
        self.assertEqual(report["blockedByGate"], {"postgres":1, "static":1, "walking":2})
        self.assertEqual((report["blockedSelectedFiles"], report["remainingFiles"], report["attempts"]), (4,6,0))
        with ledger.private(self.folder) as fd:
            self.assertEqual(ledger.read(fd)["events"], [])

    def test_an_unrecognized_fixture_import_needs_review(self):
        with TemporaryDirectory(dir=self.f.home) as base:
            source = Path(base)
            for name, text in [("accounts","import {unavailable} from './postgres-fixture.mjs'"),
                               ("static-rollback", "process.env.CEREBRO_STATIC_REHEARSAL"),
                               ("phantom-shift","process.env.PHANTOM_NPZ"),
                               ("phantom-steps","process.env['PHANTOM_NPZ']")]:
                (source/(name+".test.mjs")).write_text(text)
            self.assertEqual(n.gated(source,["accounts.test.mjs","static-rollback.test.mjs",
                                             "phantom-shift.test.mjs","phantom-steps.test.mjs"]),
                             {0:"postgres",1:"static",2:"walking",3:"walking"})
            (source/"novel.test.mjs").write_text("process.env.PHANTOM_NPZ")
            with self.assertRaises(ValueError):
                n.gated(source, ["novel.test.mjs"])
            (source/"novel.test.mjs").write_text("import {startPostgres} from './postgres-fixture.mjs'")
            with self.assertRaises(ValueError):
                n.gated(source, ["novel.test.mjs"])


if __name__ == "__main__":
    unittest.main()
