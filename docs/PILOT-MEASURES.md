# Measuring a local research pilot

For human observations, use the [sleep review procedure](RESEARCH-OBSERVATION.md). It records setup and review separately from team-job receipts.

Use [pilot-measures.mjs](../scripts/pilot-measures.mjs) to distinguish
receipt counts, successful worker time, observed interruptions and
settled expenses. The script works offline and emits aggregate JSON to
standard output. It does not query a database, upload records, change
a job or estimate a price. Treat even the aggregate as private until
reviewed. Small groups and costs can identify a team.

## Evidence available now

The [EEG launch timeline](EEG-RESUME-TIMES.md) shows the observed
intervals after all eight forced exits, two requested stops and six
normal block boundaries on the fifth training fold. These observations
are separate from the [five-fold recovery drill](EEG-REBUILD-RESTORE.md)
and the team service. They provide no estimate of a researcher's setup
time or the cost of a production pilot.

| Source | Observed result | Scope |
| --- | --- | --- |
| Separate encoder training rebuild, December 20 | 9 of 100 fits, 4 paired starts. Each of two checks found zero differences beyond its tolerance among those 9 fits. | Both checks cover the same slots. The other 91 slots lack a result here. |
| Completed encoder evaluation, December 24 | 100 of 100 fits, 50 paired starts. All 100 validation losses agreed within 1e-12. Maximum absolute difference 3.33e-16. | Published aggregate checked against the reviewed release. |
| One fresh offline annotation worker invocation, December 29 | One exact report match. 1,198 ms wall time, 812 ms CPU time, 16,384 KiB peak process RSS. | Local CHB-MIT text summaries only, one CPU. No queue or operator workflow. |

These 2026 observations come from separate checks. The encoder reports
describe fit slots. They cannot establish team job throughput, failures,
time spent between the reports or staff effort. The [two
engines](EVIDENCE-AUDIT.md) replayed the same partial rebuild. The
[completed evaluation](EEG-ENCODER-RESULTS.md) is separate. The
[annotation worker](TEAM-REPLAYS.md) compared the entire recomputed
aggregate with the release using the existing source locks. Its elapsed
time includes process startup and result checking. CPU and RSS cover the
child. Timing varies between runs.

**Operator setup, recovery intervals, real pilot failure and access
exception totals, and incurred costs remain unknown.** These checks
supply no user enrollment, clinical outcome or production budget evidence.

## Reproduce or inspect locally

Run from the checkout with Node 20 or newer. The first command reads
only checked-in aggregate reports, validates their SHA-256 pins and
rechecks the fold counts and tolerances. It does not retrain the models.
The second requires the existing [verified annotation cache](EVENT-REVIEW.md)
in an operator-owned directory with mode 0700 outside the checkout. It
invokes the reviewed worker directly on Linux with HTTP access disabled.
Use a trusted absolute `REPLAY_PYTHON` path if overriding `/usr/bin/python3`.
The third command uses synthetic schema fixtures in the test suite.

```sh
node scripts/pilot-measures.mjs --reference
node scripts/pilot-measures.mjs --chb-local "$REPLAY_CHB_DIR"
node --test --test-concurrency=1 tests/pilot-measures.test.mjs
```

For private JSON, use a local POSIX directory outside the checkout.
The directory and file must belong to the current operator with no
group or other permissions. Use mode 0700 for the parent directory
and 0600 for the file. Symbolic links, multiply linked inputs, duplicate
keys, files over 2 MiB and excessive nesting are rejected. Keep output
in a similarly protected location.

```sh
umask 077
node scripts/pilot-measures.mjs --file "$P/window.json"
```

A failed local replay exits 1. Invalid input, missing source or setup
errors exit 2. A valid report can contain failures and unknowns. Never
infer that the reported jobs succeeded just because reporting succeeded.

### Existing files

- Supply an original `cerebro-team-replay-v1` download from the
  account page or a JSON array of those objects. Use one export per
  job at the cutoff. The script checks worker pins, fingerprints,
  states, attempts, review fields and timestamps. The `byMethod`
  breakdown separates annotation, neonatal observer, imagery and full EEG archive runs.
  The previous imagery label is accepted with the same imagery pin.
  A receipt sample
  alone cannot establish the total number of submissions. Completion,
  cohort failure counts and cost per verification stay null.
- For encoder training, pass standard output from
  [eeg_run_ledger.py](../scripts/eeg_run_ledger.py), with schema
  `cerbro-run-status-v1`, or the `cerbro-recovery-v1` aggregate from
  [eeg_recovery.py](../scripts/eeg_recovery.py). Keep the detailed
  inventory and checkpoints private. The tool accepts the two
  aggregate validation replay formats as well. Saved epochs identify
  work retained. They supply no recovery clock.

### Reconciled operating window

A team operator should freeze the scope and record the cutoff before
reviewing results. Prepare one UTF-8 JSON object with **all** the
fields below. Omit private free text, team and person names, logs,
credentials, billing references and file paths. Use UTC timestamps
with milliseconds and a trailing `Z`. The window includes its start
and excludes its end.

| Field | Required value |
| --- | --- |
| `schema` | `cerebro-pilot-window-v1` |
| `start`, `end` | Strictly ordered timestamp strings |
| `receipts` | Array of up to 1,000 original exports. Include failures, cancellations and open jobs. Use one reviewed code release. |
| `submitted`, `submissionsSha256` | Independent job count and commitment described below. Set both to null if unavailable. |
| `setups`, `resumes`, `access`, `cost` | Each is null when unavailable, otherwise an object as described below. |

Capture every newly created job ID in an independent private submission
register. Deduplicate retries of the same request. Include later-deleted
jobs. The commitment is lowercase SHA-256 over UTF-8 JSON of the sorted,
unique lowercase UUID strings, without whitespace or a final newline.
The following Python expressions use a list named `job_ids` from that
private register. Never derive the denominator from the retained
receipts alone.

```python
import hashlib
import json

ordered = sorted(set(job_ids))
submitted = len(ordered)
submissionsSha256 = hashlib.sha256(json.dumps(ordered, separators=(",", ":")).encode()).hexdigest()
```

An unavailable register or missing receipts suppresses cohort rates.
Repeated IDs, excess receipts or a different set at the same count
invalidate the input. Retain a receipt snapshot at the cutoff. A later
review updates its timestamp and the script cannot reconstruct a prior
state from a newer export.

Each non-null measurement object must contain `evidenceSha256`, a
lowercase SHA-256 reference to the original retained operator record.
The operator must verify the underlying document separately. Hashes
and exported receipts do not establish authorship, staff independence,
invoice validity or completeness.

- **Setup** uses `planned` and `records`. For each observed session supply
  an independent random UUIDv4 `token`, `startedAt` when assisted setup
  began, and `readyAt` when the operator confirmed readiness to submit
  a first job. Use null for an unfinished session. Set `planned` from
  the original schedule, at most 1,000. Unrecorded sessions and
  unfinished ones remain separate.
- **Resume** uses `records`. Supply `job` from the private receipt,
  `attempt` for the new claim, `interruptedAt` from the interruption
  monitor and `resumedAt` for the accepted replacement claim. Use
  synchronized clocks. Each transition to attempt 2 or 3 can appear
  once. Intervals must fit in the observed job timeline without overlap.
  Only measured intervals enter the median and maximum. The expected
  number is the sum of started retries among observed jobs. A requeued
  job still waiting for another claim is counted separately.
- **Access** uses matching `start`, `end`, `coverage` of `complete`
  or `partial`, and nonnegative integer `exceptions`. Count each distinct
  documented access-policy exception once from the designated register.
  An HTTP failure alone cannot establish an exception. Partial evidence
  reports the count seen and leaves the total null.
- **Cost** uses matching `start`, `end`, `coverage`, `basis` of
  `invoice` or `settled-ledger`, `scope` of `compute` or `all-in`,
  `currency` and `actualMicros`. Supply the settled expense in millionths
  of one currency unit as a decimal **string** of up to 18 digits with
  no sign or leading zeros. Use USD, EUR, GBP, CAD, AUD, CHF or JPY.
  Include failed attempts, retries and cancellations in the same cost
  boundary. For all-in reporting include attributable staff, storage
  and other operating charges. If allocation to this cohort is
  incomplete use partial coverage. Enter zero only if documented.

## Interpreting the output

Verified completion is the fraction of all submitted jobs that reached
an exact aggregate match. The terminal fraction additionally includes
failures and cancellations. Mismatch frequency is calculated only among
observed comparisons that returned a match or a numerical mismatch.
Timeout, memory, source, interruption and worker failures remain separate.
A review decision to investigate a verified result is counted separately
from a numerical discrepancy. Failure counts cover final job states.
Individual failed attempts are unavailable in the receipt.

Successful CPU and elapsed measurements apply only to the successful
invocation. The tool never infers setup or interruption timing by
subtracting job creation and update timestamps. A missing section stays
null. Measured durations include observation and missing counts, and an
empty duration sample has no median or maximum.

Per-verification cost divides actual expense by verified jobs only
after reconciling all submitted job IDs, observing all terminal states,
obtaining complete charges and observing at least one verification.
The result is a string rounded to the nearest millionth, ties upward.
The original numerator and job count remain available. Keep compute
and all-in comparisons separate. Avoid publishing small-cell summaries
or treating a one-run measurement as a service target.

## Review a period offline

From **Overview → Replay and recovery** open one reporting window or a set of original team receipt files. The UI accepts up to 1,000 jobs and 2 MiB per selection. It runs the same counting and eligibility code as the command above. A single receipt or list provides a sample only. A list cannot establish how many requests were lost or deleted. No project or team record is created and no file is sent to the server. Clearing the view removes its current selections and calculations.

To compare two months, supply a separate reporting window for each, with the earlier one ending at or before the current start. Jobs must be distinct across the two windows. The view uses the earlier month as the reference. The completion difference is withheld unless both periods include a nonempty reconciled submission list, every job has a terminal state and the observed public method sets match. Changes in workload and team composition can still affect results. A duplicate job, incompatible method, missing source digest or altered match fingerprint fails the check.

Use **Export aggregate** only after reviewing the disclosure risk. The JSON omits dates, account and job identifiers, filenames, project fingerprints, evidence references and individual job times. It retains counts by public method, time summaries and expense aggregates, which can disclose information in small teams. Keep the original files separately because a later verification needs them. An unsigned file cannot authenticate its preparer, the independent submission list or the external accounting evidence.

The public section shows separately dated, measured results from the [27 input checks and both earlier 25-method attempts](PRIVATE-QUALIFICATION.md#expanded-replay-of-27-methods), [restored training run](EEG-RUN-RESTORE.md) and [team replay rehearsal](TEAM-REPLAY-DRILL.md). These concern separate units and are never pooled with a selected reporting window. The browser checks its installed release snapshot. The command-line operator can also check the source files and input permissions.

To rebuild the static reference after reviewing changed public reports or method locks, run `node scripts/pilot-release.mjs --write` and `npm run gen:hosts`. Check it with `node scripts/pilot-release.mjs --check`. The generator reads only the three named aggregate reports and the four installed worker definitions. It accepts no file argument.
