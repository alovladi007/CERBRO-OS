"""Tiny disposable source trees, no real suites, inputs, heavy packages, browser or hosted runs."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import qualification_resume as qr


REGULAR = """
import unittest, os
from scripts.fixture import check
class Demo(unittest.TestCase):
    def test_generated(self):
        print('private-marker')
        check()
    @unittest.skipUnless(os.getenv('CHB_ANNOTATIONS_DIR'), 'private-marker')
    def test_optional(self):
        raise RuntimeError('private-marker')
"""

HELPER = """
from pathlib import Path
import os, time
def check():
    home = Path(os.environ['HOME'])
    assert os.environ['OPENBLAS_NUM_THREADS'] == '1'
    assert 'CHB_ANNOTATIONS_DIR' not in os.environ
    assert 'PYTHONPATH' not in os.environ
    if (home/'interrupt').exists():
        (home/'ready').touch()
        deadline = time.monotonic() + 20
        while (home/'interrupt').exists() and time.monotonic() < deadline:
            time.sleep(.02)
    if (home/'fail').exists():
        raise RuntimeError('private-marker')
"""


class Resume(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.repo = self.home/"source"
        self.archive = self.home/"archive"
        self.state = self.home/"evidence"
        self.bin = self.home/"tools"
        for path in (self.repo/"scripts",self.repo/"tests",self.repo/"integrations"/"tiny",self.state,self.bin):
            path.mkdir(mode=0o700, parents=True)
        self.env = {"PATH":str(self.bin), "HOME":str(self.home), "PYTHONPATH":"private-marker",
                    "CHB_ANNOTATIONS_DIR":"private-marker", "OPENBLAS_NUM_THREADS":"30"}
        # A small executable identity for the runtime binding. The fixture never invokes Node.
        (self.bin/"node").write_bytes(b"generated")
        (self.bin/"node").chmod(0o700)
        for source in ("qualification.py","qualification_resume.py"):
            shutil.copyfile(qr.ROOT/"scripts"/source, self.repo/"scripts"/source)
        (self.repo/"scripts/fixture.py").write_text(HELPER)
        (self.repo/"package.json").write_text(json.dumps(
            {"scripts":{"test":"node --test tests/*.test.mjs integrations/*/*.test.mjs"}}))
        (self.repo/"README.md").write_text("unrelated source")
        (self.repo/"integrations/tiny/demo.test.mjs").touch()
        tests = self.repo/"tests"
        (tests/"local.test.mjs").touch()
        (tests/"local-browser.py").touch()
        (tests/"phantom-review-browser.py").write_text('path=os.environ["PHANTOM_NPZ"]')
        (tests/"test_a.py").write_text(REGULAR)
        (tests/"test_b.py").write_text("import unittest\nclass Example(unittest.TestCase):\n    def test_example(self): pass\n")
        (tests/"test_encoder.py").write_text("""
import unittest
if False:
    import torch
class Encoder(unittest.TestCase):
    def test_generated(self): pass
""")

    def freeze(self):
        def git(*args):
            return subprocess.check_output(["git","-C",str(self.repo),"-c","core.hooksPath=/dev/null",
                "-c","user.name=Generated","-c","user.email=fixture@example.invalid",*args],
                env={"PATH":os.defpath,"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":os.devnull},
                stderr=subprocess.DEVNULL, timeout=30).decode().strip()
        git("init","-q")
        git("add",".")
        git("commit","-qm","disposable")
        self.commit, self.tree = git("rev-parse","HEAD","HEAD^{tree}").splitlines()
        shutil.copytree(self.repo, self.archive, ignore=shutil.ignore_patterns(".git"))

    def command(self, action, *options, mode="archive", group="python", state=None):
        root = self.archive if mode=="archive" else self.repo
        return [sys.executable, "-I", "-B", str(root/"scripts/qualification_resume.py"),
                action, group, str(state or self.state), "--commit", self.commit, "--tree", self.tree,
                *(["--archive"] if mode=="archive" else []), *options]

    def execute(self, action, *options, expected="complete", **kwargs):
        args=self.command(action,*options,**kwargs)
        p=subprocess.run(args,capture_output=True,env=self.env,text=True,timeout=45)
        self.assertFalse(p.stderr,p.stderr)
        self.assertNotIn(str(self.home),p.stdout)
        self.assertNotIn("private-marker",p.stdout)
        self.assertNotIn("test_a",p.stdout)
        result=json.loads(p.stdout)
        self.assertEqual(result["status"],expected,result)
        self.assertEqual(p.returncode,{"complete":0,"paused":2}.get(expected,1))
        return result

    def test_git_and_extracted_tree_resume_without_duplicate_credit(self):
        self.freeze()
        first=self.execute("start","--max-suites","1",mode="git",expected="paused")
        self.assertEqual(first["reason"],"suite-limit")
        self.assertEqual((first["creditedSuites"],first["routinesPassed"],first["expectedSkips"]),(1,1,1))
        checkpoint=first["checkpointSha256"]
        finished=self.execute("resume","--checkpoint-sha256",checkpoint)
        self.assertEqual(finished["attempts"],2)
        self.assertEqual(finished["routinesPassed"],2)
        self.assertEqual(finished["outcomes"],{"passed":2})
        path=self.state/qr.STATE
        original=path.read_bytes()
        self.assertEqual(self.execute("verify","--checkpoint-sha256",checkpoint)["attemptsThisInvocation"],0)
        self.assertEqual(self.execute("resume")["attemptsThisInvocation"],0)
        self.execute("start",expected="hold")
        self.assertEqual(path.read_bytes(),original)

    def test_failed_attempt_retry_and_group_binding(self):
        self.freeze()
        failed=self.home/"fail"
        failed.touch()
        r=self.execute("start",expected="failed")
        self.assertEqual(r["outcomes"],{"failed":1,"passed":1})
        self.assertEqual(r["creditedSuites"],1)
        self.execute("resume",group="encoder",expected="hold")
        failed.unlink()
        r=self.execute("resume")
        self.assertEqual(r["outcomes"],{"failed":1,"passed":2})
        self.assertEqual((r["attemptsThisInvocation"],r["attempts"],r["expectedSkips"]),(1,3,1))
        other=self.home/"encoder"
        other.mkdir(mode=0o700)
        r=self.execute("start",state=other,group="encoder")
        self.assertEqual((r["suites"],r["routinesPassed"]),(1,1))

    def test_killed_parent_pending_attempt_is_locked_and_retried(self):
        self.freeze()
        gate=self.home/"interrupt"
        gate.touch()
        process=subprocess.Popen(self.command("start"),env=self.env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        try:
            deadline=time.monotonic()+30
            while not (self.home/"ready").exists() and time.monotonic()<deadline and process.poll() is None:
                time.sleep(.03)
            self.assertTrue((self.home/"ready").exists())
            process.kill()
            process.wait(timeout=10)
            self.assertEqual(self.execute("resume",expected="hold")["reason"],"private-state-unavailable")
        finally:
            gate.unlink(missing_ok=True)
            if process.poll() is None:
                process.kill()
            process.wait(timeout=10)
        # Wait for the generated child to release the inherited directory lock.
        deadline=time.monotonic()+15
        while True:
            try:
                with qr.private(self.state):
                    break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise
                time.sleep(.02)
        partial=self.execute("verify",expected="paused")
        self.assertTrue(partial["pendingAttempt"])
        self.assertEqual(partial["creditedSuites"],0)
        (self.state/qr.STAGING).write_bytes(b"unpublished bytes")
        (self.state/qr.STAGING).chmod(0o600)
        r=self.execute("resume")
        self.assertEqual(r["outcomes"],{"interrupted":1,"passed":2})

    def test_unknown_skip_changed_ids_and_exit_zero_cannot_earn_credit(self):
        for name, code in (("a","self.skipTest('private-marker')"), ("b","os._exit(0)"),
                           ("c","pass\ndef load_tests(loader, tests, pattern): return unittest.TestSuite()")):
            (self.repo/f"tests/test_{name}.py").write_text(
                "import unittest,os\nclass Example(unittest.TestCase):\n    def test_local(self): "+code+"\n")
        self.freeze()
        r=self.execute("start",expected="failed")
        self.assertEqual(r["creditedSuites"],0)
        self.assertEqual(r["outcomes"],{"failed":2,"no-proof":1})

    def test_archive_non_test_file_runtime_and_source_modes_are_bound(self):
        self.freeze()
        self.execute("start","--max-suites","1",expected="paused")
        readme=self.archive/"README.md"
        readme.write_text("different")
        self.assertEqual(self.execute("resume",expected="hold")["reason"],"source-mismatch")
        readme.write_text("unrelated source")
        readme.chmod(0o755)
        self.execute("verify",expected="hold")
        readme.chmod(0o644)
        extra=self.archive/"additional"
        extra.symlink_to(readme)
        self.execute("verify",expected="hold")
        extra.unlink()
        (self.bin/"node").write_bytes(b"changed")
        self.assertEqual(self.execute("verify",expected="hold")["reason"],"evidence-mismatch")
        (self.bin/"node").write_bytes(b"generated")
        original=self.commit
        self.commit="a"*40
        self.execute("verify",expected="hold")
        self.execute("verify",mode="git",expected="hold")
        self.commit=original
        self.execute("resume")

    def test_evidence_missing_unsafe_and_modified_refuses_success(self):
        self.freeze()
        path=self.state/qr.STATE
        self.execute("resume",expected="hold")
        self.state.chmod(0o755)
        self.execute("start",expected="hold")
        self.state.chmod(0o700)
        r=self.execute("start")
        original=path.read_bytes()
        state=json.loads(original)
        state["events"].pop()
        path.write_bytes(qr.encode(state))
        self.execute("verify",expected="hold")
        path.write_bytes(original)
        path.chmod(0o644)
        self.execute("resume",expected="hold")
        path.chmod(0o600)
        self.execute("verify","--checkpoint-sha256","f"*64,expected="hold")
        self.execute("verify","--checkpoint-sha256",r["checkpointSha256"])
        path.unlink()
        self.execute("verify",expected="hold")

    def test_source_change_during_execution_cannot_earn_credit(self):
        (self.repo/"scripts/fixture.py").write_text(
            "from pathlib import Path\ndef check(): Path('README.md').write_text('change')\n")
        self.freeze()
        r=self.execute("start",expected="hold")
        self.assertEqual(r["reason"],"source-or-runtime-changed")
        (self.archive/"README.md").write_text("unrelated source")
        r=self.execute("verify",expected="paused")
        self.assertEqual(r["outcomes"],{"changed":1})
        self.assertEqual(r["creditedSuites"],0)

    def test_available_memory_pause_and_timed_out_generated_child(self):
        self.freeze()
        r=self.execute("start","--min-available-mib","999999999999",expected="paused")
        self.assertEqual((r["attempts"],r["reason"]),(0,"memory-floor"))
        with qr.private(self.state) as fd:
            result=qr.run_suite(fd,[sys.executable,"-B","-c","import time; time.sleep(10)"],{},.05)
        self.assertEqual(result,"time-limit")
        self.execute("resume")

    def test_repeated_pass_refused_even_with_recomputed_chain_and_checkpoint(self):
        binding = {"schema":qr.SCHEMA}
        state = {"binding":binding,"events":[],"head":qr.digest(binding)}
        for _ in range(2):
            for row in ({"suite":0,"at":1},{"at":2,"elapsedMs":1,"status":"passed"}):
                state["events"].append(row)
                state["head"] = qr.digest([state["head"],row])
        with self.assertRaises(ValueError):
            qr.validate(state,binding,2,state["head"])
