# Review a synthetic GPU trial budget offline

[batch_gpu_budget.py](../scripts/batch_gpu_budget.py) answers two questions.

1. Would the approved number of synthetic evaluations and possible repeat
   submissions fit the reviewed budget under the supplied price model?
2. For the same window, do the observed submissions, execution intervals
   and settled invoice agree with the approved definition and limits?

**This command grants no authority and cannot enforce a spending cap.**
It reads a private directory without making changes. It has no provider
client, job submission, resource creation or cancellation path. There are
no built-in market prices. A timeout and a price estimate do not bound
an invoice. The tool does not verify live isolation, authenticate approvers,
test GPU hardware, open scientific inputs or establish model performance.

The scope is the [existing generated paired-feature smoke test](NEURO-EXPANSION.md#paired-learning-and-aws-preparation)
in the research account in us-east-1. Commercial workloads, controlled
data and other training or evaluation plans are outside this format.

## Operator workflow

1. Follow the independent [deployment gates](../deploy/aws/README.md).
   Verify account ownership, permissions, current isolation evidence, queue
   and image identity, approved budget, applicable price quote, spending
   controls and stop procedure with the responsible operators. This
   runbook does not supply any of those approvals.
2. Freeze the exact JSON bytes produced by [batch_gpu_plan.py](../scripts/batch_gpu_plan.py)
   for the reviewed image and accounts. Retain the image review and actual
   versioned job configuration separately. Verify the expected code, runtime,
   image provenance, queue, launch settings and restrictions independently.
3. Have the reviewer pin the exact UTF-8 budget bytes, including references
   to the frozen definition, rate evidence, original approval evidence and
   [isolation summary](AWS-ISOLATION-EVIDENCE.md). Obtain the budget digest
   independently of the private input directory. Review the underlying
   approval and rate documents separately. Their hashes are references only.
4. Run the forecast locally. A hold requires investigation before any
   scheduling decision. Repeat the independent live checks before a real
   trial. This tool never contacts the accounts.
5. If an independently authorized trial occurs, freeze the complete
   observation inventory, including failures, cancellations and repeat
   submissions. Obtain its exact digest separately. After settlement,
   repeat with the matching reviewed invoice allocation and its own digest.
   Resolve missing, late and unrelated charges with the billing owner.

Use Python 3.12 and the existing custody dependencies on POSIX. The script
reuses the custody verifier's file checks and canonical JSON utility,
independently of the commercial OpenNeuro custody workflow. Supply an
operator-owned 0700 directory outside the repository without symlink path
components. Store each of the following files under its exact lowercase
SHA-256 digest without an extension. Use operator-owned 0600 regular files
with one hard link. Keep pins and files out of public logs and Git. Never
supply credentials, raw bills, raw audit logs or participant data.

| Input | Maximum | How selected |
| --- | ---: | --- |
| Reviewed budget | 64 KiB | Independent `--budget-sha256` |
| Frozen job definition | 64 KiB | `definitionSha256` from budget |
| Existing isolation summary | 64 KiB | `isolationSha256` from budget |
| Observed activity | 4 MiB | Independent `--observations-sha256` for reconciliation |
| Reviewed invoice allocation | 1 MiB | Independent `--invoice-sha256`. Omission holds settlement. |

```sh
python3 -I -B scripts/batch_gpu_budget.py forecast "$PRIVATE" \
  --budget-sha256 "$BUDGET_SHA256"

python3 -I -B scripts/batch_gpu_budget.py reconcile "$PRIVATE" \
  --budget-sha256 "$BUDGET_SHA256" \
  --observations-sha256 "$OBSERVATIONS_SHA256" \
  --invoice-sha256 "$INVOICE_SHA256"
```

All accepted objects have exactly the listed fields. Extra and duplicate
keys are rejected. SHA-256 values are nonzero lowercase hexadecimal strings.
Use UTC strings at whole-second precision in `YYYY-MM-DDTHH:MM:SSZ` form.
Monetary inputs use [pilot reporting units](PILOT-MEASURES.md), decimal
**strings** of 1–18 digits representing millionths of one currency unit.
No sign, fractions, leading zeroes or implicit currency conversion. Enter
`"0"` only with supporting evidence. Never turn an unknown rate into zero.

## Reviewed budget

| Field | Meaning |
| --- | --- |
| `schema` | `cerbro-gpu-budget-v1` |
| `plane`, `scope`, `region` | `research`, `synthetic-only`, `us-east-1` |
| `researchAccount`, `commercialAccount` | Distinct 12-digit strings matching the two isolation records |
| `queueArn` | One reviewed research queue of form `arn:aws:batch:us-east-1:<research-account>:job-queue/<name>`. This reader supports names with 1–128 ASCII letters, digits, underscores or dashes. |
| `imageSha256` | Independently reviewed image digest without the algorithm prefix |
| `definitionSha256`, `isolationSha256` | Exact byte pins including whitespace and final newlines |
| `approvalEvidenceSha256`, `rateEvidenceSha256` | References to independent approval and quote evidence for this scope and window |
| `reviewedUTC`, `expiresUTC` | Inclusive approved start and exclusive end. Use the actual reviewed window. |
| `plannedTrials`, `maxResubmissions` | Positive logical trial count and nonnegative total additional submissions across the whole cohort. This bounded reader handles up to 4,096 combined submissions. |
| `maxConcurrent` | Reviewed simultaneous execution limit from 1 to `plannedTrials` |
| `currency`, `ceilingMicros` | USD, EUR, GBP, CAD, AUD, CHF or JPY and the approved expense ceiling |
| `hostHourMicros` | Reviewed rate per occupied **whole host hour** allocated to one attempt, including the compute and memory covered by the quote |
| `minimumSeconds`, `incrementSeconds`, `overheadSeconds` | Reviewed charge minimum, rounding step and allocation overhead for an attempt. Seconds must be nonnegative integers up to 2³¹−1. Increment must be positive. |
| `perSubmissionMicros`, `sharedReserveMicros` | Additional charge per submitted job and one reserve for other trial expenses. Include allocated idle time, storage, logging, networking, service charges and other relevant costs once across the inputs. |

The tool regenerates the definition from both accounts and the image pin.
It uses a typed canonical comparison of the entire structure, including
command, environment, user, root filesystem, resources, retry strategy
and timeout. The current plan requests one GPU, two vCPUs and 8,192 MiB,
one attempt and 600 seconds. Re-run review if the plan changes.

The [existing isolation checker](../scripts/aws_isolation_evidence.py) runs
at both ends of the approved interval. Its 30-day evidence convention must
cover the interval. A future end tests projected age only. The command cannot
know future state. Forecasts outside the approved window are held. Historical
reconciliation uses the original review window, so a later invoice need not
be misrepresented as new isolation evidence. Never apply a historical result
to a new launch.

### Arithmetic

For each potential execution, add the reviewed overhead to 600 seconds,
take the larger of that sum and the minimum, then round up to a whole
billing increment. Multiply by the host hourly rate, divide by 3,600
and round up to a whole micro-unit. Add the per-submission charge.
Multiply by planned trials, add the shared reserve once and include a
separate reserve at the same unit cost for every permitted resubmission.
Concurrency never discounts occupied time. This model assumes a separate
host allocation per execution. Obtain an appropriate allocation model
before applying it to pooled hosts or variable pricing.

Observed repricing repeats that calculation with each observed execution
duration in place of the timeout. A terminal job with no start retains
the overhead and minimum assumption. Every reported automatic retry adds
another modeled host allocation, but per-submission charges apply once per
job. The quote is never substituted for an invoice.

## Activity inventory

Use a single homogeneous, operator-reviewed job inventory. Include all
submitted jobs even if they never started. Preserve the external evidence
for each job's actual effective definition, launch overrides and queue.
Do not silently discard a mismatched submission.

| Field | Required value |
| --- | --- |
| `schema`, `budgetSha256` | `cerbro-gpu-observations-v1` and the original budget byte pin |
| `account`, `queueArn` | Research account and queue in the budget |
| `inventorySha256` | Digest of the independent source inventory retained by the operator |
| `throughUTC`, `coverage` | Observation cutoff through which the inventory is `complete` or `partial`. Use the budget start as the beginning. |
| `submitted`, `reportedAttempts` | Independent submitted-job count and started execution count. Use null for an unknown attempt count. Counts are nonnegative integers up to 2³¹−1. |
| `jobs` | Array of up to 4,096 rows defined below |

Each job has exactly these fields.

- `submissionSha256` is a unique digest of the stable submission reference.
  Keep the mapping private for invoice allocation.
- `effectiveDefinitionSha256` is computed from the effective configuration
  projected onto the full original definition. Check actual image digest,
  queue and overrides. Use SHA-256 of Python sorted, compact ASCII JSON,
  as in `corpus_lifecycle.fingerprint`. This differs from the raw byte
  digest of the frozen definition. Copying the approved hash into a row
  without inspecting the actual launch cannot establish a match.
- `trial` is the one-based planned trial number. `ordinal` counts that
  trial's distinct submissions from one. A repeat requires an earlier
  terminal unsuccessful submission for the trial. Simultaneous copies
  or a repeat after success are held for review.
- `submittedUTC` and `terminalUTC` give submission and completion times.
  Use null for the latter if the job is pending. `status` is `queued`,
  `running`, `succeeded`, `failed`, `timeout` or `cancelled`.
- `attempts` lists the executions within this submission in order. Use
  an empty array only for confirmed no-start queued, failed or cancelled
  jobs. Use null when records are missing. Each execution has
  `startedUTC`, `endedUTC` and `outcome`. A running execution has null
  end time. The final outcome matches job status. Earlier failures or
  timeouts followed by further starts are counted as automatic retries
  and violate the frozen one-attempt plan.

The summary reports recorded active seconds by outcome, total initial
queue wait among timed starts, and peak overlap of half-open execution
intervals. Running intervals extend only to the observation cutoff. Account
for timestamp precision separately. Execution seconds measure elapsed
allocation, not GPU utilization. Under the one-GPU plan complete durations
also give reserved GPU-seconds. Missing attempts, unfinished work, an open
window, incomplete coverage or plan drift leave the final quantity and
observed repricing unknown.

## Invoice allocation

Use a separately reviewed allocation from settled billing records. Resolve
refunds, credits, exchange rates and shared attribution outside the tool.
If the evidence cannot support exact nonnegative allocations, retain partial
coverage and investigate with the billing owner.

| Field | Required value |
| --- | --- |
| `schema`, `budgetSha256`, `observationsSha256` | `cerbro-gpu-invoice-v1` and both exact reviewed document digests |
| `account`, `currency`, `fromUTC`, `throughUTC` | Same account, currency, budget start and inventory cutoff |
| `invoiceEvidenceSha256`, `settledUTC` | Digest of the reviewed original billing evidence and settlement time at or after cutoff |
| `coverage` | `complete` or `partial` |
| `allocations` | Array of up to 4,096 objects with `submissionSha256` and `actualMicros`. Include a unique line for every job, even a documented zero. Unknown or duplicate submission references are refused. |
| `sharedMicros`, `totalMicros` | Allocated common expenses and independently reported total. Use null for unavailable amounts. |

Settlement requires complete coverage through the end of the approved
window, all submitted jobs accounted for and terminal, all allocations
present, known shared charges and exact agreement with the reported total.
An independently settled charge can remain known when execution telemetry
is incomplete. The overall result still holds. The output reports recorded
subtotals separately. Actual-minus-forecast uses the full forecast including
resubmission reserve. Actual-minus-observed-quote uses reported execution
durations. Negative margins indicate an overrun.

## Respond to the summary

The `cerbro-gpu-budget-check-v1` output omits paths, job IDs, account
numbers and evidence digests. Even aggregates and spending can be sensitive.
Keep them private. Exit 0 means only that the forecast was within budget
or that the records reconciled. Reconciliation does not imply that any job
succeeded or that scientific results are valid. Treat a hold, nonzero exit,
missing output or unknown schema as requiring review. Never pipe the result
to an automatic launch command.

| Reason | Operator response |
| --- | --- |
| `invalid-inputs`, `invalid-budget`, `invalid-isolation`, `invalid-definition`, `window-closed` | Check file boundaries, pins, exact account pair, evidence ages, plan and approval window. Request independent review of any changed plan. |
| `forecast-limit`, `observed-model-limit`, `spend-limit` | Pause additional scheduling through the authorized operator. Compare the original quote, runtime estimate and invoice separately. Include any pending charges. |
| `submission-limit`, `trial-limit`, `resubmission-limit`, `automatic-retries`, `retry-history` | Reconcile the full submission list and retry origins. Retain failed and cancelled attempts. |
| `effective-plan-drift`, `outside-window`, `concurrency-limit`, `attempt-timeout-exceeded`, `runtime-limit` | Compare launch overrides, images, actual execution times and parallel allocation with the frozen plan. Escalate unexpected activity. |
| `invalid-observations`, `incomplete-inventory`, `attempt-count`, `missing-attempts`, `window-incomplete`, `unfinished-jobs` | Recover the matching inventory and attempt evidence, verify final states and close the window. |
| `invalid-invoice`, `missing-invoice`, `incomplete-invoice`, `invoice-discrepancy` | Check the source invoice, account, period, units, shared amounts and one allocation per submitted job. |

## Tests

```sh
python3 -I -B -m unittest discover -s tests -p test_batch_gpu_budget.py
```

The [generated tests](../tests/test_batch_gpu_budget.py) reuse the isolation
fixtures, with deliberately arbitrary arithmetic inputs. No prices, invoices,
approvals, account access or GPU outcomes in those tests are real.
