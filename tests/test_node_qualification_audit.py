"""Generated histories and inert source fixtures only. No test children or runtime probes."""
from collections import Counter
from contextlib import redirect_stdout, redirect_stderr
from copy import deepcopy
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import node_qualification_audit as audit
import test_qualification_resume as generated

node, ledger = audit.node, audit.ledger


def chain(state):
    head = ledger.digest(state["binding"])
    for event in state["events"]:
        head = ledger.digest([head, event])
    state["head"] = head
    return state


def history(binding, *items):
    events = []
    for index, item in enumerate(items):
        if index % 2 == 0:
            event = dict(at=index+1, suite=item)
        else:
            proof = dict(tests=2, suites=1, orderSha256=ledger.digest("test-order")) if item == "passed" else None
            event = dict(at=index+1, status=item, elapsedMs=None if item == "interrupted" else 9, tap=proof)
        events.append(event)
    return chain(dict(binding=binding, events=events))


class NodeAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        f = cls.fixture = generated.Resume()
        f.setUp()
        cls.addClassCleanup(f.doCleanups)
        for name, marker in (("accounts","import './postgres-fixture.mjs'"),
                             ("static-rollback","process.env.CEREBRO_STATIC_REHEARSAL"),
                             ("phantom-shift","process.env.PHANTOM_NPZ")):
            (f.repo/"tests"/(name+".test.mjs")).write_text(marker+"; throw Error('private-marker')")
        f.freeze()
        with node.audit.candidate_root(f.archive):
            source, _ = ledger.source_tree(f.commit, f.tree, True)
        cls.catalog = ledger.q.discover(f.archive)
        cls.paths = cls.catalog["groups"]["node"]
        cls.gates = node.gated(f.archive, cls.paths)
        cls.plain = [i for i in range(len(cls.paths)) if i not in cls.gates]
        cls.binding = dict(schema=node.SCHEMA, commit=f.commit, tree=f.tree, sourceSha256=source,
                           discoverySha256=ledger.digest(cls.catalog), runtimeSha256=ledger.digest("runtime"),
                           runnerSha256=audit.runner_identity({}))

    def setUp(self):
        f = self.fixture
        temp = TemporaryDirectory(dir=f.home)
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.file = self.folder/ledger.STATE
        self.full = history(self.binding, *(v for i in range(len(self.paths)) for v in (i,"passed")))
        self.write(self.full)
        self.argv = [str(f.archive), str(self.folder), "--archive", "--commit", f.commit, "--tree", f.tree,
                     "--source-sha256", self.binding["sourceSha256"], "--runtime-sha256", self.binding["runtimeSha256"]]

    def write(self, state):
        self.file.write_bytes(ledger.encode(state))
        self.file.chmod(0o600)
        self.head = state["head"]

    def inspect(self, expected="hold", *flags, head=None):
        before = self.file.read_bytes()
        out, err = StringIO(), StringIO()
        with redirect_stdout(out), redirect_stderr(err), patch.object(node, "runtime", side_effect=AssertionError) as runtime, \
                patch.object(node.tap, "invoke", side_effect=AssertionError) as child:
            code = audit.main([*self.argv, "--checkpoint-sha256", head or self.head, *flags])
        self.assertEqual(before, self.file.read_bytes())
        child.assert_not_called()
        runtime.assert_not_called()
        self.assertEqual(err.getvalue(), "")
        for private in (str(self.fixture.home), "private-marker", "accounts.test", "PHANTOM_NPZ", "orderSha256", '"events"'):
            self.assertNotIn(private, out.getvalue())
        report = json.loads(out.getvalue())
        self.assertEqual(report["status"], expected, report)
        self.assertEqual(code, 1 if expected=="hold" else 2 if expected=="partial" and "--require-complete" in flags else 0)
        self.assertFalse(report["filesRerun"] or report["releaseApproved"] or report["runtimeRechecked"] or report["rawTapRechecked"])
        if expected == "hold":
            self.assertNotIn("coverage", report)
            self.assertNotIn("summarySha256", report)
        else:
            self.assertEqual(report.pop("summarySha256"), ledger.digest(report))
            self.assertEqual(report["candidateSha256"], ledger.digest(report["candidate"]))
        return report

    def preview(self, enabled=()):
        blocked = [gate for gate in self.gates.values() if gate not in enabled]
        n = len(self.paths)
        return dict(self.binding, node="v24.24.0", files=n, selectedFiles=n, heapMiB=192,
                    initialCheckpointSha256=ledger.digest(self.binding),
                    selectionSha256=ledger.digest(list(range(n))), blockedFiles=len(blocked),
                    blockedSelectedFiles=len(blocked), blockedByGate=dict(Counter(blocked)),
                    enabledGates=sorted(enabled), postgresTcp=False, fileListSha256=ledger.digest(self.paths),
                    releaseApproved=False, elapsedMs=1, status="preview", reason=None)

    def receipt(self, report):
        path = self.fixture.home/"preview.json"
        raw = (json.dumps(report, sort_keys=True)+"\n").encode("ascii")
        path.write_bytes(raw)
        return ["--receipt", str(path), "--receipt-sha256", sha256(raw).hexdigest()]

    def test_complete_tree_and_archive_match_without_launching_runtime(self):
        report = self.inspect("complete", "--require-complete")
        self.argv[:3] = [str(self.fixture.repo), str(self.folder)]
        self.assertEqual(self.inspect("complete"), report)
        counts = report["coverage"]
        self.assertEqual((counts["files"], counts["creditedFiles"], counts["creditedTests"], counts["creditedSuites"]),
                         (5, 5, 10, 5))
        self.assertEqual(counts["creditedTapSkips"], 0)
        self.assertTrue(counts["cleanFirstPass"])
        self.assertEqual(counts["anchoredLedgerSha256"], ledger.digest(self.full))
        self.assertIsNone(counts["enabledGates"])
        self.assertIsNone(counts["blockedFiles"])
        self.assertEqual(counts["prerequisites"]["postgres"], dict(files=1, attempted=1, credited=1))

    def test_failed_attempts_and_pending_are_not_skips_or_credit(self):
        self.write(history(self.binding, 0,"invalid-tap",0,"interrupted",0,"passed",1,"time-limit",2,"timeout",2))
        partial = self.inspect("partial")
        self.assertEqual(self.inspect("partial", "--require-complete"), partial)
        c = partial["coverage"]
        self.assertEqual((c["attempts"], c["retries"], c["retriedFiles"], c["creditedFiles"]), (6,3,2,1))
        self.assertEqual((c["pending"], c["neverAttempted"], c["unresolvedFiles"]), (1,2,1))
        self.assertEqual((c["timedAttempts"], c["untimedAttempts"], c["measuredAttemptMs"]), (4,2,36))
        self.assertEqual(c["recoveredOutcomes"], {"invalid-tap":1,"interrupted":1})
        self.assertEqual(c["unresolvedOutcomes"], {"time-limit":1})
        self.assertIsNone(c["rejectedAttemptSkips"])
        self.assertFalse(c["cleanFirstPass"])

    def test_completed_after_retry_preserves_outcomes(self):
        state = deepcopy(self.full)
        prefix = history(self.binding, 0,"failed",0,"output-limit")
        state["events"][:0] = prefix["events"]
        self.write(chain(state))
        report = self.inspect("complete", "--prior-checkpoint-sha256", prefix["head"], "--require-complete")
        self.assertFalse(report["coverage"]["cleanFirstPass"])
        self.assertEqual(report["coverage"]["recoveredOutcomes"], {"failed":1,"output-limit":1})
        self.assertEqual(report["coverage"]["creditedFiles"], 5)
        self.inspect("hold", "--prior-checkpoint-sha256", self.full["head"])
        self.inspect("hold", "--prior-checkpoint-sha256", self.head)

    def test_strict_checkpoint_and_unconfirmed_suffix(self):
        head = history(self.binding, 0,"passed",1)["head"]
        self.inspect(head=head)
        c = self.inspect("partial", "--inspect-tail", "--require-complete", head=head)["coverage"]
        self.assertEqual((c["pending"], c["creditedFiles"], c["unconfirmedEvents"]), (1,1,7))
        self.inspect("hold", "--inspect-tail", "--prior-checkpoint-sha256", self.head, head=head)
        self.inspect("hold", "--inspect-tail", head=ledger.digest("unknown"))
        start = ledger.digest(self.binding)
        c = self.inspect("partial", "--inspect-tail", head=start)["coverage"]
        self.assertEqual((c["neverAttempted"], c["creditedFiles"]), (5,0))
        self.write(history(self.binding, 0,"changed",0,"passed"))
        self.inspect("hold", "--inspect-tail", head=start)
        self.inspect()

    def test_preview_pins_and_original_gate_consistency(self):
        flags = self.receipt(self.preview())
        self.inspect("hold", *flags)  # Archive records passes in blocked files.
        self.write(history(self.binding, self.plain[0],"passed"))
        c = self.inspect("partial", *flags)["coverage"]
        self.assertEqual(c["blockedByGate"], {"postgres":1,"static":1,"walking":1})
        self.assertEqual((c["blockedFiles"], c["enabledGates"], c["remainingFiles"]), (3,[],4))
        self.inspect("hold", *flags[:-1], ledger.digest("unrelated"))
        self.inspect("hold", *flags[:2])
        for update in (dict(blockedFiles=0),dict(status="complete"),dict(postgresTcp=True),
                       dict(runtimeSha256=ledger.digest("other")),dict(releaseApproved=True),dict(extra="private-marker")):
            self.inspect("hold", *self.receipt(dict(self.preview(), **update)))

    def test_summary_must_match_anchored_prefix(self):
        prefix = history(self.binding, self.plain[0],"passed")
        self.write(prefix)
        totals, *_ = node.validate(prefix, self.binding, len(self.paths), set(self.gates), self.head)
        report = dict(self.preview(), **totals, attemptsThisInvocation=1)
        report.update(status="paused", reason="missing-prerequisites")
        flags = self.receipt(report)
        self.inspect("partial", *flags)
        self.write(history(self.binding, self.plain[0],"passed",self.plain[1],"passed"))
        self.inspect("hold", *flags)
        self.inspect("partial", "--inspect-tail", *flags, head=prefix["head"])
        self.write(self.full)
        totals, *_ = node.validate(self.full, self.binding, len(self.paths), set(), self.head)
        report = dict(self.preview(audit.GATES), **totals, attemptsThisInvocation=0)
        report["status"] = "complete"
        c = self.inspect("complete", *self.receipt(report))["coverage"]
        self.assertEqual(c["blockedFiles"], 0)
        self.inspect("hold", *self.receipt(dict(report, retries=1)))

    def test_source_and_runtime_cannot_cross_candidates(self):
        for key in ("--runtime-sha256", "--source-sha256", "--tree", "--commit"):
            index = self.argv.index(key)+1
            old = self.argv[index]
            self.argv[index] = "a"*len(old)
            self.inspect()
            self.argv[index] = old
        for key in ("runnerSha256","runtimeSha256","discoverySha256"):
            self.write(history(dict(self.binding, **{key:ledger.digest("other")})))
            self.inspect()
        self.write(self.full)
        catalog = deepcopy(self.catalog)
        catalog["groups"]["node"].pop()
        with patch.object(ledger.q, "discover", return_value=catalog):
            self.inspect()
        readme = self.fixture.archive/"README.md"
        saved = readme.read_bytes()
        try:
            readme.write_bytes(b"changed source")
            self.inspect()
        finally:
            readme.write_bytes(saved)

    def test_reject_malformed_staging_locked_and_ambiguous_inputs(self):
        self.inspect("hold", "--checkpoint-sha256", self.head)
        self.inspect("hold", "--bad", "private-marker")
        with ledger.private(self.folder):
            self.inspect()
        staging = self.folder/ledger.STAGING
        staging.touch(mode=0o600)
        self.inspect()
        staging.unlink()
        self.file.chmod(0o644)
        self.inspect()
        self.file.chmod(0o600)
        self.file.write_bytes(self.file.read_bytes()+b"\n")
        self.inspect()

    def test_evidence_replacement_under_advisory_lock_holds(self):
        raw = ledger.encode(self.full)
        def replace(*args):
            temp = self.fixture.home/"replacement"
            temp.write_bytes(raw)
            temp.chmod(0o600)
            temp.replace(self.file)
        with patch.object(audit, "confirm_receipt", side_effect=replace):
            self.assertEqual(self.inspect()["reason"], "evidence-changed")

    def test_tap_claims_and_duplicate_passes_fail_closed(self):
        for proof in (dict(tests=0), dict(tests=999999), dict(orderSha256="0"*64), dict(skipped=1)):
            state = deepcopy(self.full)
            state["events"][1]["tap"].update(proof)
            self.write(chain(state))
            self.inspect()
        for items in ((0,"passed",0,"passed"), (0,"changed"), (True,"passed"), (7,"passed"), (1,"skipped")):
            self.write(history(self.binding, *items))
            self.inspect()
        self.full["events"][1]["elapsedMs"] = 4
        self.write(self.full)  # Stale head.
        self.inspect()
