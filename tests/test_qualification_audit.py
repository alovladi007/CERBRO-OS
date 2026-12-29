"""Only small generated candidates and metadata-only environments. No real qualification evidence."""
from contextlib import redirect_stderr, redirect_stdout
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import qualification_audit as audit
import test_qualification_resume as generated

runner = audit.runner


def environment(home, group):
    """A disposable interpreter with inert version labels. No wheels, science imports or real runs."""
    env = home/group
    (env/"bin").mkdir(parents=True)
    binary = env/"bin/python"
    binary.symlink_to(Path(sys.executable).resolve())
    (env/"pyvenv.cfg").write_text(f"home = {binary.resolve().parent}\ninclude-system-site-packages = false\n")
    site = env/f"lib/python{sys.version_info.major}.{sys.version_info.minor}/site-packages"
    fallback = env/"secondary"
    site.mkdir(parents=True)
    (site/"secondary.pth").write_text(str(fallback)+"\n")

    def metadata(base, name, version):
        path = base/(name.replace("-","_")+"-"+version+".dist-info")
        path.mkdir(parents=True)
        (path/"METADATA").write_text(f"Metadata-Version: 2.1\nName: {name}\nVersion: {version}\n")

    for name, version in audit.PROFILES[group].items():
        metadata(site,name,version)
    # Duplicate distributions appear later on sys.path and must not hide the active versions.
    metadata(fallback,"numpy","0.0.1")
    metadata(fallback,"scipy","0.0.1")
    return binary


class Combined(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        fixture = cls.fixture = generated.Resume()
        fixture.setUp()
        cls.addClassCleanup(fixture.doCleanups)
        fixture.env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8")
        workflow = fixture.repo/audit.COMPATIBLE[2]
        workflow.parent.mkdir(parents=True)
        shutil.copyfile(audit.HERE.parent/audit.COMPATIBLE[2],workflow)
        fixture.freeze()
        cls.binaries, cls.states, cls.heads = {}, {}, {}
        for group in audit.GROUPS:
            cls.binaries[group] = environment(fixture.home,group)
            folder = cls.states[group] = fixture.home/("state-"+group)
            folder.mkdir(mode=0o700)

            def execute(action, *options, expected=0):
                args = fixture.command(action,*options,group=group,state=folder)
                args[0] = str(cls.binaries[group])
                proc = subprocess.run(args,capture_output=True,text=True,timeout=60,env=fixture.env)
                if proc.returncode!=expected or proc.stderr:
                    raise AssertionError("Generated fixture failed: "+proc.stdout)
                return json.loads(proc.stdout)

            if group=="python":
                (fixture.home/"fail").touch()
                cls.earlier = execute("start","--max-suites","1",expected=2)["checkpointSha256"]
                (fixture.home/"fail").unlink()
                # Model a lost acknowledgement after persisting a launch. No claimed result.
                with runner.private(folder) as fd:
                    state = runner.read(fd)
                    runner.save(fd,state,{"suite":1,"at":state["events"][-1]["at"]+1})
                execute("resume")
            else:
                execute("start")
            cls.heads[group] = execute("verify")["checkpointSha256"]

    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.source = self.root/"archive"
        shutil.copytree(self.fixture.archive,self.source)
        self.states_copy = {}
        for group in audit.GROUPS:
            self.states_copy[group] = self.root/group
            shutil.copytree(self.states[group],self.states_copy[group])
        self.enterContext(patch.dict(os.environ,self.fixture.env,clear=True))
        self.argv = [str(self.source),"--archive","--commit",self.fixture.commit,"--tree",self.fixture.tree]
        for group in audit.GROUPS:
            self.argv.extend(["--"+group,str(self.binaries[group]),"--"+group+"-state",str(self.states_copy[group]),
                              "--"+group+"-checkpoint-sha256",self.heads[group]])

    def option(self, key, value):
        self.argv[self.argv.index("--"+key)+1] = str(value)

    def inspect(self, expected=None):
        out, err = io.StringIO(), io.StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            status = audit.main(self.argv)
        self.assertFalse(err.getvalue())
        report = json.loads(out.getvalue())
        for private in (str(self.root),str(self.fixture.home),"private-marker","test_a","CHB_ANNOTATIONS_DIR"):
            self.assertNotIn(private,out.getvalue())
        self.assertEqual(status, int(expected is not None),report)
        self.assertFalse(report["releaseApproved"])
        self.assertEqual(report["suitesRerun"],0)
        if expected:
            self.assertEqual(report,audit.result("hold",reason=expected))
        return report

    def change(self, group, operation, rehash=True):
        path = self.states_copy[group]/runner.STATE
        state = json.loads(path.read_bytes())
        operation(state)
        if rehash:
            head = runner.digest(state["binding"])
            for event in state["events"]:
                head = runner.digest([head,event])
            state["head"] = head
            self.option(group+"-checkpoint-sha256",head)
        path.write_bytes(runner.encode(state))

    def test_exact_groups_skip_accounting_and_attempt_history_recheck_without_writes(self):
        def contents():
            return {p:p.read_bytes() for p in self.root.rglob("*") if p.is_file()}
        before = contents()
        report = self.inspect()
        self.assertEqual(report["status"],"complete")
        self.assertEqual(report["candidate"]["tree"],self.fixture.tree)
        total = report["totals"]
        self.assertEqual((total["suites"],total["declaredMethods"],total["routinePasses"],total["permittedSkips"]),
                         (3,4,3,1))
        self.assertEqual(total["outcomes"],{"failed":1,"interrupted":1,"passed":3})
        self.assertEqual((total["attempts"],total["timedAttempts"],total["untimedAttempts"]),(5,4,1))
        self.assertEqual((total["retries"],total["retriedSuites"]),(2,2))
        self.assertFalse(total["cleanFirstPass"])
        self.assertEqual(report["groups"]["python"]["checkpointSha256"],self.heads["python"])
        self.assertEqual(report["groups"]["encoder"]["routinePasses"],1)
        proc = subprocess.run([sys.executable,"-I","-B",audit.__file__,*self.argv],env=self.fixture.env,
                              capture_output=True,text=True,timeout=60)
        self.assertEqual(proc.returncode,0,proc.stdout)
        self.assertEqual(proc.stderr,"")
        self.assertEqual(json.loads(proc.stdout),report)
        self.assertEqual(report.pop("summarySha256"),runner.digest(report))
        self.assertEqual(before,contents())

    def test_old_checkpoint_is_insufficient_even_if_resume_would_accept_it(self):
        self.option("python-checkpoint-sha256",self.earlier)
        self.inspect("python-storage")

    def test_same_ledger_twice_or_swapped_assignments_never_confer_credit(self):
        self.option("encoder-state",self.states_copy["python"])
        self.inspect("invalid-inputs")
        self.option("python-state",self.states_copy["encoder"])
        self.option("encoder-checkpoint-sha256",self.heads["python"])
        self.inspect("invalid-inputs")
        self.option("python-checkpoint-sha256",self.heads["encoder"])
        self.inspect("python-runtime")

    def test_changed_source_or_mismatched_candidate(self):
        self.option("commit","a"*40)
        self.inspect("python-history")
        self.option("commit",self.fixture.commit)
        (self.source/"README.md").write_text("private-marker")
        self.inspect("candidate-mismatch")

    def test_incomplete_rehashed_history_and_pending_claim(self):
        self.change("encoder",lambda s:s["events"].pop())
        self.inspect("encoder-history")
        self.change("encoder",lambda s:s["events"].clear())
        self.inspect("encoder-history")

    def test_mutated_ledger_invalidates_digest_and_duplicate_pass_refused(self):
        self.change("python",lambda s:s["events"][1].update(elapsedMs=999999999),rehash=False)
        self.inspect("python-history")
        self.change("python",lambda s:s["events"].extend(s["events"][-2:]))
        self.inspect("python-history")

    def test_other_group_test_binding_or_unknown_outcome_rejected(self):
        self.change("python",lambda s:s["binding"].update(discoverySha256="a"*64))
        self.inspect("python-history")
        original = json.loads((self.states["python"]/runner.STATE).read_bytes())
        self.change("python",lambda s:s.update(binding=original["binding"]))
        self.change("python",lambda s:s["events"][1].update(status="private-marker"))
        self.inspect("python-history")

    def test_original_runtime_profile_and_active_package_versions_required(self):
        self.option("python",self.binaries["encoder"])
        self.inspect("python-runtime")
        mismatch = environment(self.root/"misrouted","python")
        primary = next((mismatch.parents[1]/"lib").glob("python*/site-packages/numpy-*.dist-info/METADATA"))
        primary.write_text("Metadata-Version: 2.1\nName: numpy\nVersion: 0.0.2\n")
        with self.assertRaises(subprocess.CalledProcessError) as error:
            audit.profile("python",mismatch,self.states_copy["python"],self.source)
        self.assertEqual(error.exception.returncode,3)

    def test_busy_ledger_staging_modes_and_missing_file(self):
        group = self.states_copy["encoder"]
        with runner.private(group):
            self.inspect("encoder-storage")
        staged = group/runner.STAGING
        staged.touch(mode=0o600)
        self.inspect("encoder-storage")
        staged.unlink()
        state=group/runner.STATE
        state.chmod(0o644)
        self.inspect("encoder-storage")
        state.unlink()
        self.inspect("encoder-storage")

    def test_mutation_under_an_advisory_lock_during_review(self):
        original = audit.profile

        def replace(group,*args):
            if group == "encoder":
                (self.states_copy["python"]/runner.STATE).write_text("{}")
            return original(group,*args)
        with patch.object(audit,"profile",side_effect=replace):
            self.inspect("evidence-changed")

    def test_malformed_arguments_and_private_error_text_do_not_escape(self):
        self.argv.extend(["--private-marker",str(self.root)])
        self.inspect("arguments")
