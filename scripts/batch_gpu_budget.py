"""Offline forecast and invoice reconciliation for the frozen synthetic research GPU plan. No AWS calls."""
import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import aws_isolation_evidence as isolation
import batch_gpu_plan as batch
from corpus_lifecycle import canonical, decode, digest, exact, fingerprint, read_private, require, vault

BUDGET = "cerbro-gpu-budget-v1"
OBSERVED = "cerbro-gpu-observations-v1"
INVOICE = "cerbro-gpu-invoice-v1"
REPORT = "cerbro-gpu-budget-check-v1"
CURRENCIES = {"USD", "EUR", "GBP", "CAD", "AUD", "CHF", "JPY"}
TERMINAL = {"succeeded", "failed", "cancelled", "timeout"}
MAX_JOBS = 4096


@dataclass(frozen=True)
class Pins:
    budget: str
    observations: str | None = None
    invoice: str | None = None


def integer(value, minimum, maximum):
    require(type(value) is int and minimum <= value <= maximum)
    return value


def money(value):
    require(isolation.matches("0|[1-9][0-9]{0,17}", value))
    return int(value)


def instant(value):
    require(isolation.matches(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", value))
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def seconds(later, earlier):
    require(later >= earlier)
    return int((later - earlier).total_seconds())


def up(n, d):
    return (n + d - 1) // d


def document(directory, key, limit=65536):
    require(digest(key))
    return read_private(directory, key, limit, expected=key)


def controls(budget, now):
    exact(budget, ("schema plane region scope researchAccount commercialAccount queueArn imageSha256 "
                   "definitionSha256 isolationSha256 approvalEvidenceSha256 rateEvidenceSha256 reviewedUTC "
                   "expiresUTC currency ceilingMicros plannedTrials maxResubmissions maxConcurrent "
                   "hostHourMicros minimumSeconds incrementSeconds overheadSeconds "
                   "perSubmissionMicros sharedReserveMicros").split())
    require(budget["schema"] == BUDGET and budget["plane"] == "research" and
            budget["region"] == "us-east-1" and budget["scope"] == "synthetic-only")
    require(all(digest(v) for k, v in budget.items() if k.endswith("Sha256")))
    research, commercial = budget["researchAccount"], budget["commercialAccount"]
    require(all(isolation.matches("[0-9]{12}", x) for x in (research, commercial)) and research != commercial)
    require(isolation.matches(rf"arn:aws:batch:us-east-1:{research}:job-queue/[A-Za-z0-9_-]{{1,128}}",
                              budget["queueArn"]))
    start, end = instant(budget["reviewedUTC"]), instant(budget["expiresUTC"])
    require(start <= now and end > start)
    n = integer(budget["plannedTrials"], 1, MAX_JOBS)
    integer(budget["maxResubmissions"], 0, MAX_JOBS-n)
    integer(budget["maxConcurrent"], 1, n)
    require(budget["currency"] in CURRENCIES)
    money(budget["ceilingMicros"])
    money(budget["hostHourMicros"])
    money(budget["perSubmissionMicros"])
    money(budget["sharedReserveMicros"])
    for key in ("minimumSeconds", "incrementSeconds", "overheadSeconds"):
        integer(budget[key], int(key == "incrementSeconds"), 2**31-1)
    return start, end


def frozen(directory, budget):
    plan = decode(document(directory, budget["definitionSha256"]))
    expected = batch.definition(budget["researchAccount"], budget["commercialAccount"], budget["imageSha256"])
    # Python's structural equality alone would accept 1 for True and 1.0 for 1.
    require(canonical(plan) == canonical(expected))
    resources = {item["type"]:item["value"] for item in plan["containerProperties"]["resourceRequirements"]}
    require(resources == {"GPU":"1", "VCPU":"2", "MEMORY":"8192"} and
            plan["retryStrategy"] == {"attempts":1} and plan["timeout"]["attemptDurationSeconds"] == 600)
    return fingerprint(plan), plan["timeout"]["attemptDurationSeconds"]


def host_quote(b, duration):
    step = b["incrementSeconds"]
    charged = up(max(duration + b["overheadSeconds"], b["minimumSeconds"]), step) * step
    return charged, up(charged * money(b["hostHourMicros"]), 3600)


def forecast(b, duration):
    units = b["plannedTrials"] + b["maxResubmissions"]
    charged, host = host_quote(b, duration)
    unit = host + money(b["perSubmissionMicros"])
    initial = money(b["sharedReserveMicros"]) + b["plannedTrials"] * unit
    maximum = initial + b["maxResubmissions"] * unit
    return {"currency":b["currency"], "ceilingMicros":b["ceilingMicros"], "maxSubmissions":units,
            "maxConcurrent":b["maxConcurrent"], "maxGpuSeconds":duration * units,
            "timeoutSeconds":duration, "chargedHostSecondsPerSubmission":charged,
            "hostMicrosPerSubmission":str(host), "plannedMicros":str(initial),
            "resubmissionReserveMicros":str(b["maxResubmissions"] * unit),
            "maximumForecastMicros":str(maximum), "forecastMarginMicros":str(money(b["ceilingMicros"]) - maximum)}


def inventory(doc, pin, b, plan_pin, prediction, now, flags):
    exact(doc, "schema budgetSha256 account queueArn inventorySha256 throughUTC coverage submitted reportedAttempts jobs".split())
    require(doc["schema"] == OBSERVED and doc["budgetSha256"] == pin and digest(doc["inventorySha256"]))
    require(doc["account"] == b["researchAccount"] and doc["queueArn"] == b["queueArn"])
    start, end, cutoff = instant(b["reviewedUTC"]), instant(b["expiresUTC"]), instant(doc["throughUTC"])
    require(start <= cutoff <= now and doc["coverage"] in ("complete", "partial"))
    rows = doc["jobs"]
    require(type(rows) is list and len(rows) <= MAX_JOBS)
    submitted = integer(doc["submitted"], len(rows), 2**31-1)
    expected = doc["reportedAttempts"]
    if expected is not None:
        integer(expected, 0, 2**31-1)
    complete = doc["coverage"] == "complete" and submitted == len(rows)
    if cutoff < end:
        flags.add("window-incomplete")
    if not complete:
        flags.add("incomplete-inventory")
    if submitted > prediction["maxSubmissions"]:
        flags.add("submission-limit")

    seen, trials, counts = set(), defaultdict(list), Counter()
    spans, total, waits, timed = [], 0, 0, 0
    modeled = money(b["sharedReserveMicros"]) + submitted * money(b["perSubmissionMicros"])
    for row in rows:
        exact(row, ("submissionSha256 effectiveDefinitionSha256 trial ordinal submittedUTC status "
                    "terminalUTC attempts").split())
        key = row["submissionSha256"]
        require(digest(key) and key not in seen and digest(row["effectiveDefinitionSha256"]))
        seen.add(key)
        if row["effectiveDefinitionSha256"] != plan_pin:
            flags.add("effective-plan-drift")
        trial = integer(row["trial"], 1, 2**31-1)
        ordinal = integer(row["ordinal"], 1, 2**31-1)
        if trial > b["plannedTrials"]:
            flags.add("trial-limit")
        counts["resubmissions"] += int(ordinal > 1)
        submitted_at, status = instant(row["submittedUTC"]), row["status"]
        require(submitted_at <= cutoff and status in TERMINAL | {"queued", "running"})
        counts[status] += 1
        finished = None
        if status in TERMINAL:
            finished = instant(row["terminalUTC"])
            require(submitted_at <= finished <= cutoff)
        else:
            require(row["terminalUTC"] is None)
            flags.add("unfinished-jobs")
        if submitted_at < start or submitted_at >= end or (finished or cutoff) > end:
            flags.add("outside-window")
        trials[trial].append((ordinal, submitted_at, finished, status))
        attempts = row["attempts"]
        if attempts is None:
            counts["missingAttemptRecords"] += 1
            flags.add("missing-attempts")
            continue
        require(type(attempts) is list and len(attempts) <= MAX_JOBS)
        if not attempts:
            require(status in ("queued", "cancelled", "failed"))
            counts["terminalBeforeStart"] += int(finished is not None)
            # Reserve dispatch overhead and minimum even without an observed GPU start.
            modeled += host_quote(b, 0)[1]
            continue
        require(status != "queued")
        counts["automaticRetries"] += len(attempts)-1
        cursor = submitted_at
        for index, attempt in enumerate(attempts):
            exact(attempt, ("startedUTC", "endedUTC", "outcome"))
            launched, outcome = instant(attempt["startedUTC"]), attempt["outcome"]
            require(cursor <= launched <= (finished or cutoff))
            if index == 0:
                waits += seconds(launched, submitted_at)
                timed += 1
            if index < len(attempts)-1:
                require(outcome in ("failed", "timeout"))
            else:
                require(outcome == status)
            if outcome == "running":
                require(attempt["endedUTC"] is None)
                cursor = cutoff
            else:
                cursor = instant(attempt["endedUTC"])
                require(cursor <= (finished or cutoff))
            elapsed = seconds(cursor, launched)
            modeled += host_quote(b, elapsed)[1]
            if elapsed > prediction["timeoutSeconds"]:
                flags.add("attempt-timeout-exceeded")
            counts["attempts"] += 1
            counts[outcome + "Seconds"] += elapsed
            total += elapsed
            if elapsed:
                spans.extend(((launched, 1), (cursor, -1)))

    for history in trials.values():
        # Require contiguous submissions in this logical trial. No second success or overlapping retry.
        last = None
        for n, (ordinal, launched, terminal, status) in enumerate(sorted(history, key=lambda r:r[0]), 1):
            if n != ordinal or (last and (last[0] is None or last[0] > launched or last[1] == "succeeded")):
                flags.add("retry-history")
            last = terminal, status

    peak = parallel = 0
    for _, direction in sorted(spans):  # Half-open [start,end) intervals.
        parallel += direction
        peak = max(peak, parallel)
    if peak > b["maxConcurrent"]:
        flags.add("concurrency-limit")
    if counts["automaticRetries"]:
        flags.add("automatic-retries")
    if counts["resubmissions"] > b["maxResubmissions"]:
        flags.add("resubmission-limit")
    if total > prediction["maxGpuSeconds"]:
        flags.add("runtime-limit")
    if expected is None or expected != counts["attempts"]:
        flags.add("attempt-count")
    known = complete and not flags.intersection({"missing-attempts", "attempt-count", "unfinished-jobs",
                                                 "window-incomplete", "effective-plan-drift"})
    if known and modeled > money(b["ceilingMicros"]):
        flags.add("observed-model-limit")
    report = {name:counts[name] for name in ("queued", "running", "failed", "succeeded", "timeout", "cancelled",
        "resubmissions", "automaticRetries", "attempts", "missingAttemptRecords", "terminalBeforeStart")}
    report.update(submitted=submitted, observed=len(rows), jobInventoryComplete=complete, logicalTrials=len(trials),
                  reportedAttempts=expected, coversWindow=cutoff >= end, observedQuoteMicros=str(modeled) if known else None,
                  observedExecutionSeconds=total, observedPeakConcurrent=peak, timedFirstStarts=timed,
                  firstWaitSecondsTotal=waits if timed else None,
                  secondsByOutcome={s:counts[s+"Seconds"] for s in sorted(TERMINAL | {"running"})},
                  finalReservedGpuSeconds=total if known else None)
    return report, seen


def reconcile(doc, pins, b, observations, jobs, summary, prediction, now, flags):
    exact(doc, ("schema budgetSha256 observationsSha256 account currency fromUTC throughUTC settledUTC "
                "invoiceEvidenceSha256 coverage allocations sharedMicros totalMicros").split())
    require(doc["schema"] == INVOICE and doc["budgetSha256"] == pins.budget and
            doc["observationsSha256"] == pins.observations and digest(doc["invoiceEvidenceSha256"]) and
            doc["account"] == b["researchAccount"] and doc["currency"] == b["currency"] and
            doc["fromUTC"] == b["reviewedUTC"] and doc["throughUTC"] == observations["throughUTC"] and
            instant(doc["throughUTC"]) <= instant(doc["settledUTC"]) <= now)
    require(doc["coverage"] in ("complete", "partial") and type(doc["allocations"]) is list and
            len(doc["allocations"]) <= MAX_JOBS)
    known, assigned = 0, set()
    for row in doc["allocations"]:
        exact(row, ("submissionSha256", "actualMicros"))
        key = row["submissionSha256"]
        require(key in jobs and key not in assigned)
        assigned.add(key)
        known += money(row["actualMicros"])
    other = None if doc["sharedMicros"] is None else money(doc["sharedMicros"])
    stated = None if doc["totalMicros"] is None else money(doc["totalMicros"])
    subtotal = known + (other or 0)
    if max(subtotal, stated or 0) > money(b["ceilingMicros"]):
        flags.add("spend-limit")
    missing = len(jobs - assigned)
    if (doc["coverage"] != "complete" or missing or other is None or stated is None or
            not summary["jobInventoryComplete"] or not summary["coversWindow"] or summary["queued"] or summary["running"]):
        flags.add("incomplete-invoice")
    if stated is not None and (subtotal > stated or
            (not missing and other is not None and doc["coverage"] == "complete" and subtotal != stated)):
        flags.add("invoice-discrepancy")
    settled = stated if not flags.intersection({"incomplete-invoice", "invoice-discrepancy"}) else None
    quote = summary["observedQuoteMicros"]
    return {"recordedMicros":str(subtotal), "unallocatedSubmissions":missing,
            "settledMicros":str(settled) if settled is not None else None,
            "actualMarginMicros":str(money(b["ceilingMicros"]) - settled) if settled is not None else None,
            "actualMinusObservedQuoteMicros":str(settled - int(quote)) if settled is not None and quote is not None else None,
            "actualMinusForecastMicros":str(settled - int(prediction["maximumForecastMicros"]))
            if settled is not None else None}


def audit(directory, pins, mode, now=None):
    now = now or datetime.now(timezone.utc)
    out = {"schema":REPORT, "mode":mode if mode in ("forecast", "reconcile") else None,
           "scope":"synthetic-only", "authorized":False, "liveVerified":False, "submittedByTool":False,
           "forecast":None, "observations":None, "invoice":None}
    flags, stage = set(), "invalid-inputs"
    try:
        require(out["mode"] and (mode == "reconcile" or (pins.observations is None and pins.invoice is None)))
        with vault(directory) as folder:
            stage = "invalid-budget"
            b = decode(document(folder, pins.budget))
            start, end = controls(b, now)
            stage = "invalid-isolation"
            raw = document(folder, b["isolationSha256"], isolation.LIMIT)
            isolation.check(raw, b["isolationSha256"], start)
            isolation.check(raw, b["isolationSha256"], end)
            evidence = decode(raw)
            require(all(evidence[p]["account"] == b[p+"Account"] for p in isolation.PLANES))
            stage = "invalid-definition"
            effective, timeout = frozen(folder, b)
            stage = "invalid-budget"
            prediction = out["forecast"] = forecast(b, timeout)
            if int(prediction["forecastMarginMicros"]) < 0:
                flags.add("forecast-limit")
            if mode == "forecast" and now >= end:
                flags.add("window-closed")
            if mode == "reconcile":
                stage = "invalid-observations"
                observed = decode(document(folder, pins.observations, 4*1024**2))
                summary, jobs = inventory(observed, pins.budget, b, effective, prediction, now, flags)
                out["observations"] = summary
                if pins.invoice is None:
                    flags.add("missing-invoice")
                else:
                    stage = "invalid-invoice"
                    bill = decode(document(folder, pins.invoice, 1024**2))
                    out["invoice"] = reconcile(bill, pins, b, observed, jobs, summary, prediction, now, flags)
    except Exception:
        flags.add(stage)  # Only bounded reason codes leave the private directory.
    out["reasons"] = sorted(flags)
    out["status"] = "hold" if flags else ("forecast-within-budget" if mode == "forecast" else "reconciled")
    return out


class Parser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "Invalid arguments. Use --help.\n")


def main(argv=None):
    parser = Parser(description=__doc__)
    parser.add_argument("mode", choices=("forecast", "reconcile"))
    parser.add_argument("directory", type=Path)
    parser.add_argument("--budget-sha256", required=True)
    parser.add_argument("--observations-sha256")
    parser.add_argument("--invoice-sha256")
    args = parser.parse_args(argv)
    result = audit(args.directory, Pins(args.budget_sha256, args.observations_sha256, args.invoice_sha256), args.mode)
    print(json.dumps(result, sort_keys=True))
    return int(result["status"] == "hold")


if __name__ == "__main__":
    sys.exit(main())
