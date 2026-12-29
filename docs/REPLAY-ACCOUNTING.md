# Measuring replay attempts on the local worker

Use this optional check to answer two different questions.

* How many submitted jobs reached a verified result, failed or were cancelled?
* How much recorded CPU and elapsed time did the attempts consume, including retries?

One job can use up to three claims. A cancelled job may have used none.
A verified job can include two unsuccessful attempts. Start with
[the team service](TEAM-REPLAYS.md) and retain the
[pilot submission register and receipt window](PILOT-MEASURES.md).
The original success receipt alone cannot reveal the cost of retries.

## Private operator setup

1. Choose a bounded collection window on a single Linux worker. Create an
   empty directory with mode 0700 on private local storage outside the
   checkout, web root, caches and database. Give it a canonical absolute
   path. Use the existing dedicated worker account, method pins and
   database privileges. It needs no access to user or project tables.
2. Set `REPLAY_ACCOUNTING_DIR` on the worker only. Keep separate workers
   in separate directories. The directory holds at most 6,000 records,
   each at most 1 KiB, with two per ordinary attempt. Allow space for
   filesystem blocks and metadata. Finish a window before rotating
   storage. A ledger with an interrupted write needs review.
3. Run the worker normally. The database, API, browser and team receipt
   formats do not change. Omit the setting to retain the original direct
   invocation and no local accounting files. An empty setting is invalid.

```sh
umask 077
mkdir -m 700 "$PRIVATE_LEDGER"
REPLAY_ACCOUNTING_DIR="$PRIVATE_LEDGER" node scripts/replay-worker.mjs --once
```

The worker checks the directory and existing chain at startup and
checks capacity before claiming. Only its existing lease-qualified
database operation can publish a result. Loss of ownership or a
failed lease check stops local work. A failed accounting write cannot
replace the database result with a different outcome. The worker prints
the usual claim outcome with `accounting` set to `recorded`,
`unmeasured` or `incomplete`. An incomplete write stops the command
after processing that claim. Inspect the queue and the retained private
evidence before restarting. A database error can leave publication
unconfirmed even if the child has already exited.

## Offline review

Stop the worker or take a consistent private copy of the ledger. Obtain
the [pilot window](PILOT-MEASURES.md) with the original submission
commitment and one downloaded receipt per job at that cutoff. Use only
authorized exports. Keep the ledger, window, rate and report off public
storage. Supply absolute canonical paths. The window and optional rate
must be single JSON objects encoded as compact JSON or two-space
indented JSON with no duplicate keys. Files must be regular, singly
linked, private to the operator and in an operator-owned private
directory. Limits are 2 MiB for the window and 512 bytes for the rate.

```sh
node scripts/replay-costs.mjs "$PRIVATE_LEDGER" "$WINDOW"
node scripts/replay-costs.mjs "$PRIVATE_LEDGER" "$WINDOW" "$CPU_RATE"
```

This command reads no database, starts no analysis and emits only
group totals. The offline operator still has to obtain permission to
handle the exports. The program cannot certify membership, employment,
a correct invoice, an independently prepared register or operator
identity. It checks the entire ledger for consistency but counts only
attempts belonging to the supplied receipts. Other workers or windows
contribute no measurements. Use one complete ledger for a collection.
A job split across ledgers will show gaps. A stale receipt that precedes
a later recorded attempt in this ledger is rejected.

### What the counters mean

| Group | Meaning |
| --- | --- |
| `jobs` | Submitted and observed jobs, final state counts, final failure reasons and cancellations before any claim |
| `queue` | First-claim wait from PostgreSQL creation to claim, and time to cancellation if never claimed. Retry waits remain unknown because the previous transition time is overwritten. |
| `observedAttempts` | Claims implied by the supplied receipts. A missing observation remains in the denominator. |
| `retries` | The subset of second and third claims |
| `byDisposition` | Database acceptance, failure, requeue, cancellation, supersession, unconfirmed publication or missing evidence |
| `byWorkerOutcome` | Local computation outcome regardless of database acceptance |
| `evidence` | Number of captured claims and finishes. A missing finish after a job has moved on is a possible abandonment. |
| `pricing` | Known and missing coverage for the optional rate estimate, with any independently documented settled cost kept separate |

The attempt subsets overlap. Never add the worker outcome and database
disposition totals. A completed local calculation can lose its lease.
A stale final write on a cancelled job is counted under cancellation.
A process can stop before a claim is logged, leave a claim without a
finish or lose the publication response. A missing finish can also
indicate an accounting failure after a database commit. A last claim
still marked running is classified as in flight until reconciled.

* CPU microseconds include the analysis child's user and system time
  through process exit. Peak KiB is that process's high-water RSS. The
  [Linux monitor](../scripts/replay_usage.py) starts only the pinned
  replay entry point and reads `wait4` accounting even for ordinary
  failures. It receives cancellation over a private pipe and stops and
  reaps its child. The parent allows one second before stopping a
  nonresponsive process group. Missing counters stay unknown.
* Wall milliseconds cover the local invocation through startup, monitor
  overhead, result checks and process completion. They exclude queueing,
  ledger writes, database publication, unrelated service processes and
  later work. Each duration has a measured count, missing count, measured
  sum and maximum. RSS is a maximum across observed attempts. The pilot
  receipt's pre-exit CPU and wall measurements cover a different boundary.
* A missing duration never counts as zero. `measuredSum` is null for
  an empty sample. Queue times use database timestamps and depend on the
  database clock. The first wait may be unavailable for a stale lease.
  No retry wait is reconstructed from a review timestamp or CPU use.

### Optional rate and actual expenses

Supply a private object with exactly three keys. Set `currency` to USD,
EUR, GBP, CAD, AUD, CHF or JPY. Set `unit` to `cpu-hour`. Set
`microsPerHour` to an unsigned decimal **string** of at most 18 digits
representing millionths of one currency unit per CPU-hour. Choose the
rate from the operator's own record. No rate is built in. There is no
charge inferred from elapsed time, memory, provider, model or hardware.

The measured estimate multiplies the total observed CPU microseconds by
the rate and divides by 3,600,000,000. The per-verification estimate also
divides by the verified job count before a single rounding to the nearest
currency millionth, ties upward. Both include measured failed, cancelled
and superseded work. Complete estimates require a reconciled, closed
window with measured CPU for every observed attempt and no unresolved
publication. An empty compute sample stays unknown. Per-verification
estimates additionally require at least one verified job.

`unpricedObservedAttempts` counts missing CPU observations when a rate
is provided, or every observed claim when the rate is absent. Missing
job receipts leave the number of additional attempts unknown. A partial
estimate cannot establish the total operating cost. The optional
`settledExpense` is the separate pilot invoice or settled-ledger section.
Never add that amount to an estimate for the same work.

## Integrity and limits

Each [private record](../scripts/replay-accounting.mjs) has an ordered
sequence number and a digest linked to its predecessor. A finish links
to its own claim. A pseudonymous lookup key binds the job, method pin
and attempt number. A verified result must agree with its downloaded
receipt. The report omits keys, digests, job and project identifiers,
worker output, credentials, raw measurements and paths. Even an
aggregate can reveal a small group. Review it before release and apply
the institution's retention policy to all operator records.

New files use exclusive creation. Interior gaps, invalid digests,
duplicate events, unexpected files and inconsistent receipts fail
closed. Tail loss is detectable only with corresponding independent
evidence. Digests cannot authenticate authorship or prevent rewriting
the entire history. Keep independent backups. No measured production
charge, staffing cost, service-level guarantee or off-site recovery
claim follows from the generated tests.

## Checks

```sh
node --test --test-concurrency=1 tests/replay-accounting.test.mjs tests/replay-worker.test.mjs tests/pilot-measures.test.mjs
node --test --test-concurrency=1 tests/replay-accounting-postgres.test.mjs
```

The first group checks synthetic windows, cancellation, an empty-cache
failure, private file handling, missing coverage and exact rate arithmetic.
The second uses the [disposable PostgreSQL fixture](SYNC.md#postgresql-recovery-rehearsal)
and generated worker outcomes. It skips if the fixture or driver is
unavailable. Run one fixture at a time when using its loopback TCP mode.

On December 29, 2026, the isolated PostgreSQL test ran with no skips.
It reconciled five generated submissions, including cancellation on
either side of the first claim, a requeue, an ordinary failure and a
retry after an expired worker lease. The original worker had no finish
record in the last scenario. Its CPU contribution stayed unknown.
The fixture was stopped and removed after the run.
