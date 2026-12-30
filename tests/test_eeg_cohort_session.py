"""Controlled process tests. All numerical inputs are prior public summaries, never new observations."""
from copy import deepcopy
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_cohort_session as op

JOIN = (ROOT/"docs/EEG-DEVELOPMENT-JOIN.json").read_bytes()
SOURCE = (ROOT/"docs/EEG-SOURCE-REPLAY.json").read_bytes()
# Stand-in workers exercise subprocess boundaries, timing parsing and persistence.
# These fixtures do not load recordings or produce any scientific result.
FIXTURE = """
import json,sys,time
from pathlib import Path
source = Path('docs/EEG-SOURCE-REPLAY.json').read_bytes()
verify = sys.argv[2] == 'verify'
mode = sys.argv[3]
if mode == 'timeout':
    time.sleep(10)
if mode == 'failure':
    sys.exit('private fixture failure')
if mode == 'interrupted':
    raise KeyboardInterrupt
if verify:
    sys.stdout.buffer.write(source.replace(b'"corrected": 650', b'"corrected": 651') if mode == 'changed' else source)
else:
    with Path(sys.argv[1]).open('xb') as stream:
        stream.write(source)
    if mode == 'extra-output':
        print('unrecognized output')
if mode != 'missing':
    print(json.dumps(dict(cohort='source', repeated=verify, elapsedMillis=1, peakKiB=10, cpuMillis=2)), file=sys.stderr)
"""


class CohortSession(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.first = self.root/"join-first.json"
        self.second = self.root/"join-second.json"
        self.dest = self.root/"journal"
        self.training = self.root/"development.npz"
        self.phys = self.root/"phys"
        self.graz = self.root/"graz"
        self.cho = self.root/"cho"
        for name in ("folds", "rehearsal", "joined", "phys", "graz", "cho"):
            (self.root/name).mkdir(mode=0o700)
        op.save(self.first, JOIN)
        op.save(self.second, JOIN)
        op.save(self.training, b"controlled input")
        self.args = op.parse(["run", "source", str(self.training), str(self.root/"folds"),
                              str(self.root/"rehearsal"), str(self.root/"joined"), str(self.first),
                              str(self.second), str(self.phys), str(self.dest), "--join-sha256", op.audit.JOIN])
        self.modes = ["success", "success"]

    def worker(self, args, verify):
        return [sys.executable, "-I", "-B", "-c", FIXTURE, str(self.dest/"first.json"),
                "verify" if verify else "first", self.modes[int(verify)]]

    def run_fixture(self):
        with patch.object(op, "runtime"), patch.object(op, "command", self.worker):
            return op.run(self.args)

    def test_unchanged_worker_and_separate_paths_for_each_cohort(self):
        for cohort, external in (("source", None), ("graz", self.graz), ("cho", self.cho)):
            self.args.cohort, self.args.external = cohort, external
            with patch.object(op, "runtime"):
                op.admission(self.args, JOIN)
            cmd = op.command(self.args, False)
            self.assertEqual(cmd[1:5], ["-I", "-B", str(op.WORKER), cohort])
            self.assertEqual(cmd[11:13], [str(self.phys), str(self.dest/"first.json")])
            self.assertEqual(cmd[13:], ["--external", str(external)] if external else [])
            self.assertEqual(op.command(self.args, True), cmd+["--verify"])
            self.args.external = None if external else self.graz
            with self.assertRaises(ValueError):
                op.admission(self.args, JOIN)

    def test_success_with_separate_processes_and_recheck(self):
        summary = self.run_fixture()
        self.assertEqual(summary["missing"], ["graz", "cho"])
        self.assertEqual(summary["pairs"][0]["recordedCpuMillis"], 4)
        self.assertEqual(summary["pairs"][0]["largestProcessKiB"], 10)
        self.assertEqual(summary["studies"]["source"]["sha256"], op.audit.SOURCE)
        self.assertFalse((self.dest/"first.json").samefile(self.dest/"verify.json"))
        for p in self.dest.iterdir():
            self.assertEqual(p.stat().st_mode & 0o077, 0)
        self.assertEqual(op.review(self.args, [self.dest]), summary)
        with self.assertRaises(ValueError):
            op.review(self.args, [self.dest, self.dest])
        self.phys.rmdir()
        self.training.unlink()
        result = subprocess.run([sys.executable, "-I", "-B", str(Path(op.__file__)), "review",
                                 str(self.first), str(self.second), str(self.dest), "--join-sha256", op.audit.JOIN],
                                capture_output=True, check=True, timeout=40)
        self.assertEqual(result.stdout, op.raw(summary))
        self.assertNotIn(str(self.root).encode(), result.stdout)
        self.assertNotIn(b"private", result.stderr)

    def test_no_clobber_and_workspace_separation(self):
        with patch.object(op, "runtime"), patch.object(op, "execute") as child:
            self.dest.mkdir(mode=0o700)
            op.save(self.dest/"original", b"preserved")
            for dest in (self.dest, self.phys/"nested", self.root/"joined"/"nested",
                         self.root/"alias"/"nested", self.root/"git"/"work"):
                if "alias" == dest.parent.name:
                    dest.parent.symlink_to(self.phys)
                if "git" == dest.parent.name:
                    dest.parent.mkdir(mode=0o700)
                    (dest.parent/".git").mkdir(mode=0o700)
                self.args.destination = dest
                with self.assertRaises(ValueError):
                    op.run(self.args)
            child.assert_not_called()
            self.assertEqual((self.dest/"original").read_bytes(), b"preserved")
            with self.assertRaises(FileExistsError):
                op.save(self.dest/"original", b"changed")

    def test_untrusted_join_receipts_stop_before_replay(self):
        with patch.object(op, "execute") as child:
            self.args.join_sha256 = "0"*64
            with self.assertRaises(ValueError):
                op.run(self.args)
            self.args.join_sha256 = op.audit.JOIN
            self.second.write_bytes(JOIN[:-1])
            with self.assertRaises(ValueError):
                op.run(self.args)
            self.second.unlink()
            os.link(self.first, self.second)
            with self.assertRaises(ValueError):
                op.run(self.args)
            self.second.unlink()
            self.second.symlink_to(self.first)
            with self.assertRaises(ValueError):
                op.run(self.args)
            child.assert_not_called()
            self.assertFalse(self.dest.exists())

    def test_failed_and_interrupted_workers_are_retained(self):
        for name in ("failure", "interrupted", "missing", "extra-output", "timeout"):
            with self.subTest(name=name):
                self.dest = self.args.destination = self.root/name
                self.args.timeout = 1 if name == "timeout" else 30
                self.modes[0] = name
                with self.assertRaises(ValueError), patch.object(op.audit, "inspect"):
                    self.run_fixture()
                self.assertFalse((self.dest/"verify-launch.json").exists())
                self.assertFalse((self.dest/"pair.json").exists())
                self.assertTrue((self.dest/"first.log").is_file())
                state = json.loads((self.dest/"first-exit.json").read_bytes())
                if name == "timeout":
                    self.assertEqual(state["stopReason"], "timeout")
                if name == "failure":
                    self.assertEqual(state["stopReason"], "process-failed")
                with self.assertRaises(ValueError):
                    op.review(self.args, [self.dest])

    def test_second_process_must_match_exact_bytes(self):
        self.modes[1] = "changed"
        with self.assertRaises(ValueError):
            self.run_fixture()
        self.assertTrue((self.dest/"verify-exit.json").is_file())
        self.assertFalse((self.dest/"pair.json").exists())
        self.assertEqual((self.dest/"first.json").read_bytes(), SOURCE)
        self.assertNotEqual((self.dest/"verify.json").read_bytes(), SOURCE)
        with self.assertRaises(ValueError):
            op.review(self.args, [self.dest])

    def test_changed_joins_during_execution_stop_second_pass(self):
        def substitute(args, verify):
            self.second.write_bytes(b"changed")
            return self.worker(args, verify)
        with patch.object(op, "runtime"), patch.object(op, "command", substitute), self.assertRaises(ValueError):
            op.run(self.args)
        self.assertTrue((self.dest/"first.json").is_file())
        self.assertFalse((self.dest/"verify-launch.json").exists())
        self.assertFalse((self.dest/"pair.json").exists())

    def test_journal_mutation_rejected(self):
        self.run_fixture()
        for p in self.dest.iterdir():
            content = p.read_bytes()
            with self.subTest(filename=p.name), self.assertRaises(ValueError):
                p.write_bytes(content+b" ")
                op.review(self.args, [self.dest])
            p.write_bytes(content)
        op.save(self.dest/"unexpected", b"stop")
        with self.assertRaises(ValueError):
            op.review(self.args, [self.dest])
        (self.dest/"unexpected").unlink()
        (self.dest/"verify.json").unlink()
        os.link(self.dest/"first.json", self.dest/"verify.json")
        with self.assertRaises(ValueError):
            op.review(self.args, [self.dest])

    def test_timing_ambiguity_wrong_role_and_unsound_limits(self):
        base = dict(cohort="source", repeated=False, elapsedMillis=12, peakKiB=4, cpuMillis=10)
        def encode(item):
            return (json.dumps(item)+"\n").encode()
        self.assertEqual(op.timing(encode(base), "source", "first")["cpuMillis"], 10)
        for values in (dict(repeated=True), dict(repeated=0), dict(cpuMillis=0), dict(peakKiB=True),
                       dict(cohort="cho"), dict(elapsedMillis=1.5), dict(extra="private")):
            with self.assertRaises(ValueError):
                op.timing(encode(dict(base, **values)), "source", "first")
        for seconds in (0, True, -100, 86401):
            with self.assertRaises(ValueError):
                op.plan("source", JOIN, seconds)

    def test_external_control_journals_keep_all_missing_studies_explicit(self):
        # Use historical margins only as schema controls for the external interfaces.
        historical = op.audit.refs.module("encoder-results")
        main = op.audit.refs.module("encoder-evaluation")
        controls = []
        for cohort in ("graz", "cho"):
            study = deepcopy(historical["studies"][cohort])
            study["starts"] = main["studies"][cohort]["starts"]
            entry = dict(op.audit.canonical(SOURCE), cohort=cohort, study=study, joint=historical["joint"][cohort])
            config = op.plan(cohort, JOIN, 3600)
            root = self.root/("control-"+cohort)
            root.mkdir(mode=0o700)
            op.save(root/"plan.json", op.raw(config))
            for phase in op.PHASES:
                announce = op.launch_record(config, phase)
                op.save(root/(phase+"-launch.json"), op.raw(announce))
                op.save(root/(phase+"-exit.json"), op.raw(dict(**announce, supervisedMillis=3,
                                                               processExit=0, stopReason=None)))
                op.save(root/(phase+".json"), op.raw(entry))
                log = dict(cohort=cohort, repeated=phase=="verify", elapsedMillis=1, peakKiB=3, cpuMillis=2)
                op.save(root/(phase+".log"), (json.dumps(log)+"\n").encode())
            op.save(root/"pair.json", op.raw(op.summarize(root, JOIN, False)[0]))
            controls.append(root)
        result = op.review(self.args, controls)
        self.assertEqual(result["missing"], ["source"])
        self.assertEqual(set(result["studies"]), {"graz", "cho"})
        self.run_fixture()
        self.assertEqual(op.review(self.args, [self.dest, *controls])["missing"], [])


if __name__ == "__main__":
    unittest.main()
