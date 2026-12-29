"""Small generated ledgers only. The generated browser and suites must never be launched."""
from contextlib import redirect_stdout
from copy import deepcopy
from hashlib import sha256
from io import StringIO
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
import browser_qualification_audit as audit
import test_qualification_resume as generated

ledger, routine = audit.ledger, audit.routine


def history(binding, *events):
    state = dict(binding=binding, events=[], head=ledger.digest(binding))
    for n, item in enumerate(events):
        if n % 2 == 0:
            event = dict(at=n+1, suite=item)
        else:
            event = dict(at=n+1, status=item, elapsedMs=None if item == "interrupted" else 7)
        state["events"].append(event)
        state["head"] = ledger.digest([state["head"], event])
    return state


class BrowserAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        f = cls.fixture = generated.Resume()
        f.setUp()
        cls.addClassCleanup(f.doCleanups)
        f.env.update(CHROMIUM_BIN=str(f.bin/"chromium"), SLEEP_PRIVATE="private-marker",
                     CEREBRO_TEST_REPLAYS="1", PHANTOM_NPZ="private-marker", LC_ALL="C.UTF-8")
        browser = f.bin/"chromium"
        browser.write_text("#!/bin/sh\necho launched > "+str(f.home/"launched")+"\nexit 1\n")
        browser.chmod(0o700)
        shutil.copyfile(audit.HERE/"browser_qualification.py", f.repo/"scripts/browser_qualification.py")
        for name in ("beta", "gamma", "local"):
            (f.repo/"tests"/(name+"-browser.py")).write_text(
                'import os\nvalue=os.getenv("SLEEP_PRIVATE")\nraise RuntimeError("private-marker")\n')
        f.freeze()
        cls.catalog, cls.candidate, _ = audit.discovery(f.archive, f.commit, f.tree, True)
        # A metadata-only venv for the local recheck. The executable browser is inert.
        env = f.home/"generated-runtime"
        (env/"bin").mkdir(parents=True)
        cls.python = env/"bin/python"
        cls.python.symlink_to(Path(sys.executable).resolve())
        (env/"pyvenv.cfg").write_text(f"home = {cls.python.resolve().parent}\ninclude-system-site-packages = false\n")
        site = env/f"lib/python{sys.version_info.major}.{sys.version_info.minor}/site-packages"
        site.mkdir(parents=True)
        cls.layers = site/"generated.pth"
        cls.layers.write_text(f"{env/'first'}\n{env/'second'}\n")
        for base, package, version in ((env/"first", "numpy", "2.2.6"), (env/"second", "numpy", "0.0.1"),
                                      (site, "playwright", "1.56.0")):
            dist = base/(package+"-"+version+".dist-info")
            dist.mkdir(parents=True)
            (dist/"METADATA").write_text(f"Metadata-Version: 2.1\nName: {package}\nVersion: {version}\n")
        probe = ("import os,sys; sys.path.insert(0,sys.argv[1]); import browser_qualification as b; "
                 "env,_,binary,_=b.environment(os.environ); print(b.ledger.runtime(env)[0],binary)")
        cls.runtime, cls.chromium = subprocess.check_output(
            [str(cls.python), "-I", "-B", "-c", probe, str(audit.HERE)], text=True, cwd=f.home,
            env=f.env, stderr=subprocess.DEVNULL, timeout=25).split()
        cls.binding = dict(cls.candidate, schema=audit.browser.SCHEMA,
                           runtimeSha256=cls.runtime, chromiumSha256=cls.chromium)

    def setUp(self):
        temp = TemporaryDirectory(dir=self.fixture.home)
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.state = self.folder/ledger.STATE
        self.full = history(self.binding, 0, "passed", 1, "passed", 2, "passed")
        self.record(self.full)
        f = self.fixture
        self.argv = [str(f.archive), str(self.folder), "--archive", "--commit", f.commit, "--tree", f.tree,
                     "--checkpoint-sha256", self.full["head"], "--runtime-sha256", self.runtime,
                     "--chromium-sha256", self.chromium]

    def record(self, state):
        self.state.write_bytes(ledger.encode(state))
        self.state.chmod(0o600)

    def inspect(self, events=None, *, expected="hold", extra=(), anchor=None):
        args = [*self.argv, "--detached", *extra]
        if events is not None:
            state = history(self.binding, *events)
            self.record(state)
            args[args.index("--checkpoint-sha256")+1] = anchor or state["head"]
        before = self.state.read_bytes()
        output = StringIO()
        with redirect_stdout(output), patch.object(audit, "local_runtime", side_effect=AssertionError), \
                patch.object(ledger, "run_suite", side_effect=AssertionError):
            code = audit.main(args)
        self.assertEqual(before, self.state.read_bytes())
        report = json.loads(output.getvalue())
        self.assertEqual(report["status"], expected, report)
        self.assertEqual(code, {"complete":0, "partial":2, "hold":1}[expected])
        for forbidden in (str(self.fixture.home), "private-marker", "beta-browser", "PHANTOM_NPZ"):
            self.assertNotIn(forbidden, output.getvalue())
        if expected != "hold":
            self.assertEqual(report.pop("summarySha256"), ledger.digest(report))
            self.assertEqual(report["runtimeMode"], "historical-pins-only")
            self.assertIsNone(report["localBenchPackageVersionsMatch"])
        else:
            self.assertNotIn("coverage", report)
        self.assertFalse(report["releaseApproved"] or report["browserLaunched"])
        return report

    def test_exact_completion_excludes_private_and_optional_coverage(self):
        report = self.inspect(expected="complete")
        self.assertEqual(report["coverage"]["suites"], 3)
        self.assertEqual(report["coverage"]["creditedSuites"], 3)
        self.assertTrue(report["coverage"]["cleanFirstPass"])
        self.assertEqual(report["scriptsWithOptionalBranches"], 3)
        self.assertEqual(report["externalScriptsExcluded"], 1)
        self.assertEqual(report["externalScriptsCredited"] + report["optionalBranchesCredited"], 0)
        self.assertFalse((self.fixture.home/"launched").exists())

    def test_partial_partition_handles_no_attempts_and_open_claim(self):
        empty = self.inspect([], expected="partial")["coverage"]
        self.assertEqual(empty["neverAttemptedIndices"], [0, 1, 2])
        r = self.inspect([2, "no-proof", 0], expected="partial")["coverage"]
        self.assertEqual((r["pendingIndex"], r["unresolvedIndices"], r["neverAttemptedIndices"]), (0, [2], [1]))
        self.assertEqual(r["unresolvedOutcomes"], {"no-proof":1})
        self.assertEqual((r["timedAttempts"], r["untimedAttempts"], r["measuredAttemptMs"]), (1, 1, 7))

    def test_recovered_interruption_and_failure_history_retained(self):
        r = self.inspect([0, "interrupted", 2, "failed", 1, "passed", 0, "time-limit", 2, "passed", 0, "passed"],
                         expected="complete")["coverage"]
        self.assertFalse(r["cleanFirstPass"])
        self.assertEqual((r["creditedSuites"], r["retries"], r["retriedSuites"]), (3, 3, 2))
        self.assertEqual((r["attempts"], r["timedAttempts"], r["untimedAttempts"]), (6, 5, 1))
        self.assertEqual(r["recoveredOutcomes"], {"failed":1, "interrupted":1, "time-limit":1})

    def test_unknown_tail_never_earns_credit_even_after_last_suite_completed(self):
        prefix = history(self.binding, 0, "passed", 2)
        events = [0, "passed", 2, "passed", 1, "passed"]
        self.inspect(events, anchor=prefix["head"])
        for tail in (events[:-1], events):
            r = self.inspect(tail, anchor=prefix["head"], extra=["--inspect-tail"], expected="partial")["coverage"]
            self.assertEqual((r["pendingIndex"], r["creditedSuites"], r["neverAttempted"]), (2, 1, 1))
            self.assertEqual(r["unanchoredEvents"], len(tail)-3)
            self.assertEqual(r["unanchoredTailOpen"], len(tail)%2 == 1)
            self.assertEqual(r["anchoredLedgerSha256"], ledger.digest(prefix))
        self.inspect(events, anchor="e"*64, extra=["--inspect-tail"])

    def test_forged_scope_duplicate_drift_and_invalid_result_fail_closed(self):
        for events in ([0, "passed", 0, "passed"], [3], [True], [1, "unknown"]):
            self.inspect(events)
        changed = self.inspect([1, "changed", 1, "passed", 0, "passed", 2, "passed"])
        self.assertEqual(changed["reason"], "recorded-source-or-runtime-change")
        for change in (dict(schema=ledger.SCHEMA), dict(group="python"), dict(discoverySha256="7"*64)):
            binding = dict(self.binding, **change)
            self.record(history(binding, 0, "passed"))
            self.inspect()
        self.state.write_bytes(ledger.encode(self.full).replace(b"passed", b"failed"))
        self.inspect()

    def test_staging_and_concurrent_writer_cannot_be_ignored(self):
        temporary = self.folder/ledger.STAGING
        temporary.write_text("private-marker")
        temporary.chmod(0o600)
        self.assertEqual(self.inspect()["reason"], "private-storage")
        temporary.unlink()
        with ledger.private(self.folder):
            self.assertEqual(self.inspect()["reason"], "private-storage")
        self.state.chmod(0o644)
        self.assertEqual(self.inspect()["reason"], "private-storage")

    def test_source_and_runtime_pins_cannot_cross_candidates(self):
        for key, length in (("--commit",40), ("--tree",40), ("--runtime-sha256",64), ("--chromium-sha256",64)):
            index = self.argv.index(key)+1
            old, self.argv[index] = self.argv[index], "1"*length
            self.inspect()
            self.argv[index] = old
        self.inspect(extra=["--require-bench-packages"])
        with patch.object(ledger.q, "discover", return_value=deepcopy(self.catalog)) as discover:
            discover.return_value["groups"]["browser"].pop()
            self.assertEqual(self.inspect()["reason"], "candidate-mismatch")

    def test_capture_change_under_advisory_lock(self):
        original = audit.history
        def replace(*args):
            data = original(*args)
            copy = self.folder/"next"
            copy.write_bytes(self.state.read_bytes())
            copy.chmod(0o600)
            copy.replace(self.state)
            return data
        with patch.object(audit, "history", replace):
            self.assertEqual(self.inspect()["reason"], "evidence-changed")

    def test_local_runtime_rechecks_active_packages_and_chromium_bytes_without_launch(self):
        f = self.fixture
        def run(env, expected, options=(), matches=True):
            child = subprocess.run([str(self.python), "-I", "-B", str(audit.HERE/"browser_qualification_audit.py"),
                                    *self.argv, *options], cwd=f.home, capture_output=True, text=True, env=env, timeout=35)
            self.assertEqual(child.stderr, "")
            self.assertNotIn(str(f.home), child.stdout)
            data = json.loads(child.stdout)
            self.assertEqual(data["status"], expected, data)
            if expected == "complete":
                self.assertEqual(data["runtimeMode"], "local-recheck")
                self.assertIs(data["localBenchPackageVersionsMatch"], matches)
            else:
                self.assertEqual(data["reason"], "runtime-mismatch")
        run(f.env, "complete", ["--require-bench-packages"])
        # The writer sorts all installed versions. Changing only which one is active leaves
        # that original fingerprint unchanged, but must fail a strict bench comparison.
        order = self.layers.read_text()
        try:
            self.layers.write_text("".join(reversed(order.splitlines(keepends=True))))
            run(f.env, "complete", matches=False)
            run(f.env, "hold", ["--require-bench-packages"])
        finally:
            self.layers.write_text(order)
        run(dict(f.env, TZ="Etc/GMT+1"), "hold")
        run(dict(f.env, CHROMIUM_EXECUTABLE=str(f.bin/"node")), "hold")
        browser = f.bin/"chromium"
        original = browser.read_bytes()
        try:
            browser.write_bytes(b"changed")
            run(f.env, "hold")
        finally:
            browser.write_bytes(original)
        self.assertFalse((f.home/"launched").exists())

    def test_pinned_routine_report_must_be_complete_for_the_exact_same_candidate(self):
        groups = {}
        for group in routine.GROUPS:
            paths = self.catalog["groups"][group]
            runtime = ledger.digest(group)
            binding = dict(self.candidate, schema=ledger.SCHEMA, group=group, runtimeSha256=runtime)
            events = [item for i in range(len(paths)) for item in (i, "passed")]
            state = history(binding, *events)
            groups[group] = routine.group_record(group, state, state["head"], self.catalog, self.candidate, runtime)
        report = routine.result("complete", candidate=self.candidate, groups=groups, totals=routine.combined(groups),
                                auditorSha256=sha256((audit.HERE/"qualification_audit.py").read_bytes()).hexdigest())
        path = self.fixture.home/"receipt.json"
        def options(record):
            pin = ledger.digest(record)
            path.write_text(json.dumps(dict(record, summarySha256=pin), sort_keys=True)+"\n")
            return ["--routine-report", str(path), "--routine-summary-sha256", pin]
        result = self.inspect(expected="complete", extra=options(report))
        self.assertFalse(result["routineLedgersRechecked"])
        stale = options(report)
        for altered in (dict(report, candidate=dict(self.candidate, tree="6"*40)), dict(report, status="hold"),
                        dict(report, scope="private"), dict(report, totals={})):
            self.assertEqual(self.inspect(extra=options(altered))["reason"], "routine-summary-mismatch")
        self.inspect(extra=stale)
        self.inspect(extra=stale[:2])


if __name__ == "__main__":
    unittest.main()
