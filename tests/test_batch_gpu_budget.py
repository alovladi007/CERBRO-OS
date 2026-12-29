"""Generated summaries and arbitrary arithmetic fixtures only. No GPU, credentials, cloud client or account."""
from contextlib import redirect_stderr, redirect_stdout
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import batch_gpu_budget as gpu
from test_aws_isolation_evidence import fixture


def digest(value):
    return sha256(value.encode()).hexdigest()


def raw(doc):
    return json.dumps(doc, indent=2).encode() + b"\n"


START = datetime(2026, 12, 29, tzinfo=timezone.utc)
NOW = START + timedelta(hours=1)


def stamp(seconds):
    return (START + timedelta(seconds=seconds)).strftime("%Y-%m-%dT%H:%M:%SZ")


def execution(start, end, outcome):
    return dict(startedUTC=stamp(start), endedUTC=stamp(end) if end is not None else None, outcome=outcome)


class Budget(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.root.chmod(0o700)
        self.evidence = fixture()
        a = self.evidence["research"]["account"]
        c = self.evidence["commercial"]["account"]
        image = digest("image")
        self.plan = gpu.batch.definition(a, c, image)
        self.plan_hash = digest(json.dumps(self.plan, sort_keys=True, separators=(",",":")))
        self.budget = dict(schema=gpu.BUDGET, plane="research", region="us-east-1", scope="synthetic-only",
            researchAccount=a, commercialAccount=c, queueArn=f"arn:aws:batch:us-east-1:{a}:job-queue/fixture",
            imageSha256=image, approvalEvidenceSha256=digest("generated-review"), rateEvidenceSha256=digest("quote"),
            reviewedUTC=stamp(0), expiresUTC=stamp(1200), currency="USD", ceilingMicros="2034", plannedTrials=2,
            maxResubmissions=1, maxConcurrent=1, hostHourMicros="3601", minimumSeconds=60, incrementSeconds=60,
            overheadSeconds=45, perSubmissionMicros="7", sharedReserveMicros="30")
        self.observed = dict(schema=gpu.OBSERVED, account=a, queueArn=self.budget["queueArn"], throughUTC=stamp(1200),
            coverage="complete", inventorySha256=digest("private-inventory"), submitted=3, reportedAttempts=2,
            jobs=[self.job(1,1,0,10,120,"failed"), self.job(1,2,130,146,300,"succeeded"),
                  self.job(2,1,150,None,160,"cancelled")])
        self.invoice = dict(schema=gpu.INVOICE, account=a, currency="USD", fromUTC=stamp(0),
            throughUTC=stamp(1200), settledUTC=stamp(1300), invoiceEvidenceSha256=digest("private-invoice"),
            coverage="complete", allocations=[dict(submissionSha256=r["submissionSha256"], actualMicros=v)
                for r,v in zip(self.observed["jobs"],("190","250","0"))], sharedMicros="15", totalMicros="455")

    def job(self, trial, ordinal, submit, start, end, status):
        return dict(submissionSha256=digest(f"private-{trial}-{ordinal}"), effectiveDefinitionSha256=self.plan_hash,
                    trial=trial, ordinal=ordinal, submittedUTC=stamp(submit), status=status,
                    terminalUTC=stamp(end) if end is not None else None,
                    attempts=[] if start is None else [execution(start,end,status)])

    def put(self, data):
        key = sha256(data).hexdigest()
        path = self.root/key
        path.write_bytes(data)
        path.chmod(0o600)
        return key

    def pins(self, mode="reconcile", invoice=True):
        self.budget.update(definitionSha256=self.put(raw(self.plan)), isolationSha256=self.put(raw(self.evidence)))
        budget = self.put(raw(self.budget))
        if mode == "forecast":
            return gpu.Pins(budget)
        self.observed.update(budgetSha256=budget)
        obs = self.put(raw(self.observed))
        self.invoice.update(budgetSha256=budget, observationsSha256=obs)
        return gpu.Pins(budget, obs, self.put(raw(self.invoice)) if invoice else None)

    def evaluate(self, mode="reconcile", invoice=True, now=None):
        now = now or (START if mode=="forecast" else NOW)
        pins = self.pins(mode, invoice)
        result = gpu.audit(self.root, pins, mode, now)
        self.assertFalse(result["authorized"] or result["liveVerified"] or result["submittedByTool"])
        for data in (self.budget["commercialAccount"], self.budget["researchAccount"], self.plan_hash,
                     pins.budget, self.budget["queueArn"], str(self.root), "private-marker", "private-"):
            self.assertNotIn(data, json.dumps(result))
        return result

    def test_timeout_overhead_rounding_and_retry_reserve_are_explicit(self):
        r = self.evaluate("forecast")
        self.assertEqual(r["status"], "forecast-within-budget")
        self.assertIsNone(r["observations"])
        self.assertIsNone(r["invoice"])
        self.assertEqual(r["forecast"], dict(currency="USD", ceilingMicros="2034", maxSubmissions=3,
            maxConcurrent=1, maxGpuSeconds=1800, timeoutSeconds=600, chargedHostSecondsPerSubmission=660,
            hostMicrosPerSubmission="661", plannedMicros="1366", resubmissionReserveMicros="668",
            maximumForecastMicros="2034", forecastMarginMicros="0"))
        self.budget["ceilingMicros"]="2033"
        self.assertEqual(self.evaluate("forecast")["reasons"],["forecast-limit"])
        self.budget.update(minimumSeconds=721, hostHourMicros="999999999999999999")
        r = self.evaluate("forecast")["forecast"]
        self.assertEqual(r["chargedHostSecondsPerSubmission"],780)
        self.assertEqual(int(r["hostMicrosPerSubmission"]), (780*999999999999999999+3599)//3600)

    def test_allocation_includes_failure_resubmission_and_cancelled_zero(self):
        self.observed["jobs"].reverse()
        r = self.evaluate()
        self.assertEqual(r["status"], "reconciled", r)
        costs, jobs = r["invoice"], r["observations"]
        self.assertEqual(costs, dict(recordedMicros="455", unallocatedSubmissions=0, settledMicros="455",
            actualMarginMicros="1579", actualMinusObservedQuoteMicros="-79", actualMinusForecastMicros="-1579"))
        self.assertEqual((jobs["logicalTrials"],jobs["submitted"],jobs["attempts"],jobs["resubmissions"]), (2,3,2,1))
        self.assertEqual((jobs["terminalBeforeStart"],jobs["cancelled"],jobs["failed"],jobs["succeeded"]), (1,1,1,1))
        self.assertEqual(jobs["firstWaitSecondsTotal"], 26)
        self.assertEqual(jobs["finalReservedGpuSeconds"], 264)
        self.assertEqual(jobs["observedQuoteMicros"],"534")
        self.assertEqual(jobs["secondsByOutcome"], dict(failed=110,succeeded=154,timeout=0,cancelled=0,running=0))

    def test_isolation_account_bindings_freshness_and_recovery(self):
        for mutate in (lambda e:e["commercial"].update(denials={}),
                       lambda e:e["research"]["restore"].update(restoredSha256="c"*64),
                       lambda e:e["research"].update(observedUTC=stamp(1))):
            self.evidence=fixture()
            mutate(self.evidence)
            self.assertEqual(self.evaluate("forecast")["reasons"], ["invalid-isolation"])
        self.evidence=fixture()
        self.budget["expiresUTC"]=stamp(31*86400)
        self.assertEqual(self.evaluate("forecast")["reasons"], ["invalid-isolation"])
        self.budget.update(expiresUTC=stamp(7200),commercialAccount="3"*12)
        self.assertEqual(self.evaluate("forecast")["reasons"], ["invalid-isolation"])

    def test_frozen_definition_requires_exact_bytes_and_typed_structure(self):
        pins = self.pins("forecast")
        (self.root/self.budget["definitionSha256"]).write_bytes(raw(self.plan)+b" ")
        self.assertEqual(gpu.audit(self.root,pins,"forecast",NOW)["reasons"], ["invalid-definition"])
        original = deepcopy(self.plan)
        for change in (lambda p:p.update(extra=1), lambda p:p["containerProperties"].update(privileged=0),
                       lambda p:p["containerProperties"].update(command=["private-marker"]),
                       lambda p:p["retryStrategy"].update(attempts=2), lambda p:p["timeout"].update(attemptDurationSeconds=600.0),
                       lambda p:p["containerProperties"].update(image="private-marker")):
            self.plan=deepcopy(original)
            change(self.plan)
            self.assertEqual(self.evaluate("forecast")["reasons"], ["invalid-definition"])

    def test_no_unreviewed_amounts_currency_or_plane(self):
        original = self.budget.copy()
        for changes in (dict(currency="private-marker"), dict(ceilingMicros=3000), dict(sharedReserveMicros="-2"),
                        dict(hostHourMicros="0.0001"), dict(hostHourMicros="0001"), dict(hostHourMicros="9"*19),
                        dict(plannedTrials=True), dict(maxResubmissions=4096), dict(maxConcurrent=0),
                        dict(incrementSeconds=0), dict(plane="commercial"), dict(scope="real"),
                        dict(approvalEvidenceSha256="0"*64),dict(rateEvidenceSha256=""),
                        dict(queueArn="arn:aws:batch:us-east-1:111111111111:job-queue/other")):
            self.budget=dict(original,**changes)
            self.assertEqual(self.evaluate("forecast")["reasons"], ["invalid-budget"])

    def test_complete_history_can_be_reconciled_after_window_without_authorizing_future_use(self):
        later=NOW+timedelta(days=60)
        self.assertEqual(self.evaluate("forecast",now=later)["reasons"], ["window-closed"])
        self.assertEqual(self.evaluate(now=later)["status"],"reconciled")

    def test_balanced_invoice_before_window_close_does_not_establish_final_totals(self):
        self.invoice["throughUTC"]=self.observed["throughUTC"]=stamp(1199)
        r=self.evaluate()
        self.assertEqual(r["reasons"],["incomplete-invoice","window-incomplete"])
        self.assertIsNone(r["invoice"]["settledMicros"])
        self.assertIsNone(r["observations"]["observedQuoteMicros"])
        self.assertIsNone(r["observations"]["finalReservedGpuSeconds"])

    def test_aggregate_execution_and_modeled_overspend_are_independent_of_billed_cost(self):
        self.observed["jobs"][2]=self.job(2,1,8,12,1200,"timeout")
        self.observed["jobs"][1]=self.job(1,2,130,135,1180,"failed")
        self.observed["reportedAttempts"]=3
        r=self.evaluate()
        self.assertTrue({"runtime-limit","observed-model-limit","attempt-timeout-exceeded"} <= set(r["reasons"]))
        self.assertNotIn("spend-limit",r["reasons"])
        self.assertEqual(r["invoice"]["settledMicros"],"455")

    def test_missing_or_pending_observations_never_give_full_runtime_or_settled_cost(self):
        self.observed.update(submitted=4,coverage="partial")
        r=self.evaluate()
        self.assertTrue({"submission-limit","incomplete-inventory","incomplete-invoice"} <= set(r["reasons"]))
        self.assertIsNone(r["observations"]["finalReservedGpuSeconds"])
        self.assertIsNone(r["invoice"]["settledMicros"])
        self.observed.update(submitted=3,coverage="complete")
        self.observed["jobs"][1]=self.job(1,2,130,146,None,"running")
        r=self.evaluate()
        self.assertEqual(r["observations"]["secondsByOutcome"]["running"],1054)
        self.assertIn("unfinished-jobs",r["reasons"])
        self.assertIsNone(r["invoice"]["settledMicros"])
        self.observed["jobs"][1]=self.job(1,2,130,None,None,"queued")
        self.assertIn("attempt-count",self.evaluate()["reasons"])

    def test_observation_counts_and_drift_fail_even_with_balanced_invoice(self):
        self.observed["jobs"][1].update(attempts=None)
        r=self.evaluate()
        self.assertTrue({"attempt-count","missing-attempts"} <= set(r["reasons"]))
        self.assertIsNone(r["observations"]["finalReservedGpuSeconds"])
        self.assertEqual(r["invoice"]["settledMicros"],"455")
        self.observed["jobs"][1]=self.job(1,2,130,146,300,"succeeded")
        self.observed["jobs"][1]["effectiveDefinitionSha256"]="e"*64
        r=self.evaluate()
        self.assertIn("effective-plan-drift",r["reasons"])
        self.assertIsNone(r["observations"]["finalReservedGpuSeconds"])

    def test_automatic_retries_overlap_timeouts_and_wrong_sequence(self):
        self.observed["jobs"][0]["attempts"]=[execution(10,40,"timeout"),execution(46,120,"failed")]
        self.observed.update(reportedAttempts=3)
        r=self.evaluate()
        self.assertEqual(r["reasons"], ["automatic-retries"])
        self.assertEqual(r["observations"]["automaticRetries"],1)
        self.assertEqual(r["observations"]["secondsByOutcome"]["timeout"],30)
        self.observed["jobs"][2]=self.job(2,1,135,140,960,"failed")
        self.observed.update(throughUTC=stamp(1000),reportedAttempts=4)
        self.invoice.update(throughUTC=stamp(1000),settledUTC=stamp(1001))
        self.observed["jobs"][1]["ordinal"]=3
        r=self.evaluate()
        self.assertTrue({"retry-history","concurrency-limit","attempt-timeout-exceeded"} <= set(r["reasons"]))
        self.assertEqual(r["observations"]["observedPeakConcurrent"],2)

    def test_bad_job_evidence_unknown_coverage_or_other_account(self):
        original=deepcopy(self.observed)
        for branch in (dict(account="1"*12),dict(queueArn="other"),dict(reportedAttempts=False),dict(throughUTC=stamp(6000)),
                       dict(submitted=1),dict(coverage="unknown"),dict(jobId="private-marker")):
            self.observed=dict(original,**branch)
            self.assertEqual(self.evaluate()["reasons"], ["invalid-observations"])
        for change in (dict(submissionSha256=original["jobs"][0]["submissionSha256"]),
                       dict(submittedUTC=stamp(301)),dict(terminalUTC=None),dict(attempts=[]),
                       dict(attempts=[execution(155,145,"succeeded")]),dict(ordinal=False)):
            self.observed=deepcopy(original)
            self.observed["jobs"][1].update(change)
            self.assertIn("invalid-observations",self.evaluate()["reasons"])

    def test_missing_duplicate_unknown_and_partial_charge_lines(self):
        r=self.evaluate(invoice=False)
        self.assertEqual(r["reasons"],["missing-invoice"])
        self.assertIsNone(r["invoice"])
        line=self.invoice["allocations"].pop()
        r=self.evaluate()
        self.assertEqual(r["invoice"]["unallocatedSubmissions"],1)
        self.assertIsNone(r["invoice"]["settledMicros"])
        self.invoice["allocations"].append(self.invoice["allocations"][0])
        self.assertIn("invalid-invoice",self.evaluate()["reasons"])
        self.invoice["allocations"][-1] = dict(line,submissionSha256=digest("unknown"))
        self.assertIn("invalid-invoice",self.evaluate()["reasons"])
        self.invoice["allocations"][-1] = line
        self.invoice.update(coverage="partial",sharedMicros=None,totalMicros=None)
        r=self.evaluate()
        self.assertEqual(r["invoice"]["recordedMicros"],"440")
        self.assertIsNone(r["invoice"]["settledMicros"])
        self.assertEqual(r["status"],"hold")

    def test_overspend_separate_from_forecast_and_unbalanced_or_cross_window_invoice(self):
        self.invoice.update(sharedMicros="1600",totalMicros="2040")
        r=self.evaluate()
        self.assertEqual(r["reasons"],["spend-limit"])
        self.assertEqual(r["invoice"]["actualMarginMicros"],"-6")
        self.invoice.update(totalMicros="2034")
        r=self.evaluate()
        self.assertIn("invoice-discrepancy",r["reasons"])
        self.assertIsNone(r["invoice"]["settledMicros"])
        for change in (dict(currency="JPY"),dict(account="3"*12),dict(throughUTC=stamp(4)),
                       dict(settledUTC=stamp(1)),dict(settledUTC=stamp(9000)),dict(totalMicros=2040)):
            original=self.invoice
            self.invoice=dict(original,**change)
            self.assertIn("invalid-invoice",self.evaluate()["reasons"])
            self.invoice=original

    def test_read_only_private_directory_no_credential_or_path_disclosure(self):
        pins=self.pins()
        before={p.name:p.read_bytes() for p in self.root.iterdir()}
        self.assertEqual(gpu.audit(self.root,pins,"reconcile",NOW)["status"],"reconciled")
        self.assertEqual(before,{p.name:p.read_bytes() for p in self.root.iterdir()})
        (self.root/pins.budget).chmod(0o644)
        self.assertEqual(gpu.audit(self.root,pins,"reconcile",NOW)["status"],"hold")
        broken=self.put(b'{"private-marker":1,"private-marker":2}')
        out,err=StringIO(),StringIO()
        with redirect_stdout(out),redirect_stderr(err):
            self.assertEqual(gpu.main(["forecast",str(self.root),"--budget-sha256",broken]), 1)
            with self.assertRaises(SystemExit):
                gpu.main(["forecast","private-marker"])
        self.assertNotIn("private-marker",out.getvalue()+err.getvalue())
        self.assertNotIn(str(self.root),out.getvalue()+err.getvalue())
        self.assertEqual(json.loads(out.getvalue())["reasons"],["invalid-budget"])

    def test_receipts_cannot_be_moved_between_budgets_and_inventories(self):
        previous = self.pins()
        self.budget["ceilingMicros"]="2050"
        revised = self.pins()
        mixed = gpu.Pins(revised.budget, previous.observations, revised.invoice)
        self.assertEqual(gpu.audit(self.root,mixed,"reconcile",NOW)["reasons"],["invalid-observations"])
        self.observed["inventorySha256"]=digest("another-inventory")
        current=self.pins()
        mixed=gpu.Pins(current.budget,current.observations,revised.invoice)
        self.assertEqual(gpu.audit(self.root,mixed,"reconcile",NOW)["reasons"],["invalid-invoice"])

    def test_generated_fresh_forecast_clean_process(self):
        now = datetime.now(timezone.utc).replace(microsecond=0)
        fmt = "%Y-%m-%dT%H:%M:%SZ"
        self.evidence = json.loads(json.dumps(self.evidence).replace("2026-12-28T01:00:00Z",
                                        (now-timedelta(hours=2)).strftime(fmt)))
        self.budget.update(reviewedUTC=(now-timedelta(hours=1)).strftime(fmt),
                           expiresUTC=(now+timedelta(hours=1)).strftime(fmt))
        pins=self.pins("forecast")
        cmd=[sys.executable,"-I","-B",gpu.__file__,"forecast",str(self.root),"--budget-sha256",pins.budget]
        process=subprocess.run(cmd,capture_output=True,text=True,env={},timeout=45)
        self.assertEqual(process.returncode,0)
        self.assertEqual(process.stderr,"")
        self.assertEqual(json.loads(process.stdout),gpu.audit(self.root,pins,"forecast",now))
        self.assertNotIn(pins.budget,process.stdout)
