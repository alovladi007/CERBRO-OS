# Reproducing public analyses as a team

This optional PostgreSQL pilot attaches a reproducibility check to a particular team project revision. The worker recomputes a public analysis from a local, checksum-verified cache. It never evaluates the team's project, a browser upload, a submitted script or a URL. A match covers the complete aggregate reference in this release. Interpretation, independent scientific replication and clinical qualification are separate questions.

## What is available

| Method | Input and expected result | Worker limits per attempt |
| --- | --- | --- |
| `chb-annotations` | [CHB-MIT text summaries](EVENT-REVIEW.md), including the published disagreements and untimed cases | 90 CPU seconds, 300 elapsed seconds, 512 MiB address space |
| `neonatal-agreement` | [Neonatal observer agreement](NEONATAL-AGREEMENT-RESULTS.md), using the release’s corrected observer A table and comparing all four Zenodo label files | 180 CPU seconds, 600 elapsed seconds, 2 GiB address space |
| `eeg-integrity` | [EEGMMIDB unilateral imagery](EEG-RELIABILITY.md), 327 recordings and the original routing controls | 3,600 CPU seconds, 7,200 elapsed seconds, 4 GiB address space |
| `eeg-archive` | [Complete EEGMMIDB](EEG-RELIABILITY.md), 1,526 recordings including those same 327. The same two runs supply the routing controls. | 3,600 CPU seconds, 7,200 elapsed seconds, 4 GiB address space |
| `epi-motion` | [Water phantom](EPI-MOTION-RECOVERY-RESULTS.md), one acquired frame and 24 digital transformations | Two passes, each below 200,000,000 bytes peak RSS |
| `state-donors` | [Matched fMRI donor budgets](STATE-DONORS-RESULTS.md), 121 sessions from 72 people | Two passes, each below 260 MiB peak RSS |
| `neonatal-intervals` | [Observer intervals](NEONATAL-INTERVAL-RESULTS.md), three readers and 79 recordings | Two passes, each below 260 MiB peak RSS |

All methods use one numerical thread on Linux. The limits are ceilings. Run one worker per provisioned CPU slot and use a container or host memory limit and private scratch space. The worker uses no cloud API, GPU, remote download or external scheduler. Elapsed time, CPU time and peak process RSS in KiB cover the successful invocation. They exclude cache construction, failed attempts and queue time. There is no provider bill or price estimate in the receipt.

For a bounded operator pilot, enable [private attempt accounting](REPLAY-ACCOUNTING.md)
before claiming work. This optional worker ledger records failures and retries separately,
checks receipt coverage offline and can apply an operator-supplied rate per CPU-hour.
Team receipts and permissions stay unchanged.

## Two-pass studies

The last three studies use separate interpreter processes in sequence. Every claim has one lease, one 900-second elapsed limit and one final result. Each process has a 180-second CPU ceiling and a 2 GiB virtual address space ceiling. Resident memory checks use the high-water mark. They do not reserve memory or limit host contention. Allow for the worker, host and filesystem cache.

Install the complete reviewed checkout, including the study plans and prior results. Before claiming work, use the read-only readiness check below with only the methods this worker supports. It checks code and supporting documents. File availability, environment compatibility, numerical results and byte equality are checked during execution. Keep the server method list separate from each worker’s list. Use one absolute `REPLAY_PYTHON` per worker.

| Worker methods | Required environment on Linux | Private cache variable |
| --- | --- | --- |
| `epi-motion` | CPython 3.12.16, NumPy 2.2.6, SciPy 1.15.3 and NiBabel 5.3.2 | `REPLAY_EPI_DIR` with the five [pinned water phantom objects](EPI-MOTION-RECOVERY-PLAN.md) |
| `state-donors` | CPython 3.12.16, NumPy 2.3.5 and SciPy 1.17.0 | `REPLAY_CONNECTOME_DIR` with the [Desikan archive](STATE-DONORS-PLAN.md) |
| `neonatal-intervals` | CPython 3.12.16 and all [transfer dependencies](../scripts/requirements-transfer.txt) | `REPLAY_NEONATAL_DIR` with the [corrected four files](NEONATAL-INTERVAL-PLAN.md) in an owner-only directory, outside every Git checkout |

An EPI worker cannot also serve the transfer studies. These releases require different NumPy and SciPy versions. The API may offer all methods if compatible workers are available. No method accepts an uploaded recording or an arbitrary program.

The worker compares complete UTF-8 reports, including the final newline, before comparing the parsed result fingerprint. In the neonatal analysis each process records a count of one. After equality, the coordinator changes only that unique count to two and verifies the entire published text. Changed rounding, missing rows, extra fields or a premature claim of two processes prevent verification. CPU times add across processes. Peak memory is the greater of the two peaks. A failed or cancelled second pass cannot create a success receipt. Optional accounting includes consumed work from both attempts within the claim. If an attempted process has no usage record, the measured claim totals remain unknown.

These operations reproduce computations on existing sources. A repeated result does not independently validate the underlying scientific hypothesis, resolve missing outcomes or establish a clinical endpoint.

## Operator setup

1. Use the [PostgreSQL deployment instructions](SYNC.md) and run the server and worker from the same reviewed release. The default file pilot cannot run team replays. Set `REPLAY_METHODS=chb-annotations` on the PostgreSQL server to expose only the annotation check. A comma-separated list such as `chb-annotations,neonatal-agreement,eeg-integrity,eeg-archive` exposes all four. Leave the setting unset to hide the API and controls.
2. Prepare the pinned public cache outside the checkout, outside the web root and outside shared storage served by the app. Follow the dataset instructions above. The root must be private to the operator, mode 0700. For EEG use the versions recorded in the release report, including NumPy and MNE. The worker refuses a partial or mismatched release. Both EEG methods read the same private root. The archive method requires all 1,526 source EDFs. The streaming audit ledger cannot replace raw sources on this worker. The two options have distinct pins. Existing imagery jobs retain their original pin.
3. Run the worker as an unprivileged Linux account with the same source checkout and private working space. Use the [worker column grants](#database-roles) below. Provision its `DATABASE_URL` in the process environment via the credential manager. The worker does not need the sync encryption key, the API account role, the user tables or access to the project contents. The Python child receives a short, fixed environment without database credentials. Restrict network egress at the host to PostgreSQL for the supervisor and disable it for the analysis process.
4. Point `REPLAY_PYTHON` to the absolute path of the review environment's Python executable. Use the canonical absolute directory `REPLAY_CHB_DIR` for annotation text, `REPLAY_NEONATAL_DIR` for the four neonatal label files and `REPLAY_EEG_DIR` for EEG. The neonatal method requires Python 3.12, NumPy 2.3.5 and SciPy 1.17.0. It checks the entire released result, including the bootstrap summaries. Its input fingerprint covers the published label file hashes. No EEG waveform is opened. Set the worker's `REPLAY_METHODS` to the methods it can perform. Run `node scripts/replay-worker.mjs --once` for one claim or omit `--once` under a process supervisor. A successful exit without output in single-claim mode means no compatible job was available.
5. Verify the health of the server and the worker separately. A queue that remains pending can indicate a missing compatible worker, expired input availability or a release mismatch. Stop accepting new submissions before removing a worker release. Leave its worker active until pending jobs finish, or cancel old jobs and explicitly request the new release. There is no automatic reinterpretation of a queued method after an update.

### Database roles

Use separate, existing logins for computing and for reading queue counts. Neither should own the
database, schema or tables, inherit broad privileges, bypass row security or have administrative
rights. Review other role memberships and grants to `PUBLIC` separately. Apply these grants as the
database administrator after schema setup, substituting the actual database and login names.

```sql
GRANT CONNECT ON DATABASE cerebro TO replay_worker, replay_reader;
GRANT USAGE ON SCHEMA public TO replay_worker, replay_reader;

GRANT SELECT (id, method, pin, attempts, created, updated, state, deadline, lease),
      UPDATE (state, attempts, updated, deadline, lease, result, failure)
  ON TABLE public.cerebro_replays TO replay_worker;

GRANT SELECT (method, pin, state, attempts, deadline)
  ON TABLE public.cerebro_replays TO replay_reader;
```

The worker grant covers [attempt accounting](REPLAY-ACCOUNTING.md). Without accounting the worker
does not need to read `updated`. The reader requires visibility of the whole queue in the operator's
database but no lease token, job ID, requester, project, specification, result or review column.
Keep both credentials out of the browser and analysis process. A table-wide grant or sharing the
application login would give these processes additional access.

### Check the queue before changing workers

1. Stop **new** requests at the controlled ingress and wait for in-flight submissions. Keep team
   cancellation and listing available. Clearing the server's `REPLAY_METHODS` hides those routes too.
   Keep the old release and its authorized caches available for draining.
2. From the proposed release, supply the dedicated reader URL in `REPLAY_CHECK_DATABASE_URL` via the
   credential manager. Specify the reader name, host or socket and database explicitly. Verify the
   target independently. Use the authorized isolated database for rehearsal. Before retiring the old
   release recheck an authoritative queue during the maintenance window. A delayed replica can miss
   work. The tool never falls back to `DATABASE_URL` and needs no sync key or input cache.
3. Set `REPLAY_METHODS` to the union of methods the replacement workers are provisioned to run from
   this release. A mixed fleet on several releases needs separate checks. Example commands for a
   replacement that supports two methods follow.

```sh
export REPLAY_METHODS=chb-annotations,eeg-integrity
node scripts/replay-readiness.mjs
node scripts/replay-readiness.mjs --require-drained
```

The check verifies selected source locks and computes the expected method pins locally. It opens
one repeatable-read, read-only transaction, disables row filtering so a restrictive policy causes
an error and groups active rows in PostgreSQL. No migrations, claims, lease renewals, writes,
analysis or job cancellations occur. Each invocation is a snapshot. Repeat after any changes.

| Status | Exit | Operator action |
| --- | --- | --- |
| `drained` | 0 | No queued or running rows. Required before the [recovery inventory](POSTGRES-RECOVERY-INVENTORY.md). |
| `compatible-queue` | 0 | Only eligible queued jobs with exact replacement pins remain. Preserve worker coverage at cutover. |
| `drain-required` | 2 | Strict mode also holds compatible queued work. Drain or obtain an authorized cancellation. |
| `wait-for-running-work` | 2 | Keep the appropriate workers available until live claims finish and expired claims are handled. |
| `drain-incompatible-work` | 2 | Keep or restore the matching reviewed worker until the old work finishes. Otherwise have an owner or editor cancel and request the new analysis separately. |
| `inspect-inconsistent-work` | 2 | Pause claims and investigate an invalid attempt or deadline, or a selected pin on a different method. The worker selects by pin before checking the method name. |
| `check-unavailable` | 1 | Hold retirement and verify arguments, release locks, reader access, schema and connection. No usable counts were obtained. |

`totals` covers active jobs only. `exact` lists the proposed public method names and locally
computed pins, including zero-count methods. `orphaned` counts jobs without an exact match in
that selection. Its causes distinguish an unselected method, a selected method with a different
pin and a selected pin paired with the wrong method. Stored names and incompatible pins are
suppressed. In strict mode the method list may be empty when retiring every worker. This makes
all remaining jobs unselected. Restrict access to these operational counts.

`queued` and `running` partition the active jobs. Valid running rows split into live leases and
expired leases using the database clock at the start of the aggregate query. Of expired leases,
`expiredBelowLimit` have attempts remaining, while `expiredAtLimit` have used all three attempts.
A worker's next claim first marks exhausted expired jobs failed, including other methods.
Only a matching worker should retry an eligible job. An invalid queued or running row is counted
in its state and flagged separately. Finished receipts have no effect on this check.

Before switching, confirm the submission freeze, stop the retiring workers gracefully and recheck.
Never rewrite a job's pin to clear a hold. Use `--require-drained` before disabling every worker or
capturing a recovery inventory. Separately verify worker availability, the Python environment,
resource limits and cache access. The reader has no access to job specifications and cannot
authenticate their contents, establish scientific validity or demonstrate recovery readiness.

For generated checks run `node --test --test-concurrency=1 tests/replay-readiness.test.mjs tests/replay-readiness-postgres.test.mjs`.
The second test uses the [disposable PostgreSQL fixture](SYNC.md#postgresql-recovery-rehearsal).
Confirm it ran without skipping. It checks column grants, stale leases, pin mismatches, row
visibility and unchanged queue contents.

## Researcher workflow

Open **Account & project sync**, create a team or join by invitation, then publish the project to that team. In **Reproduce a public analysis**, choose the team, project revision and public method. Click **Queue analysis**. Refresh to see the result. A repeated request for the same active method and project revision returns the existing job. A team can have three active jobs and retain 100 receipts.

Owners and editors may submit and cancel. Viewers may read and export receipts. A second owner or editor can accept or flag a verified result while its project revision still matches. New revisions leave the old report marked as earlier work. A decision is final for that run. A person with two accounts is not independently detected. The application cannot certify reviewer independence or qualifications. Only an owner can remove a finished receipt through the queue. Removing a project, team or requester's account also removes its associated jobs. Deleting a reviewer's account preserves the decision with the reviewer reference cleared.

Receipts include the project fingerprint and revision, method and source pins, expected and observed aggregate fingerprints, counters, status and any decision. The downloaded version omits team and account identifiers, names, input paths, project text and worker leases. Fingerprints and the job UUID can still link exports. Share only after review. They are comparison aids, not signatures or proof of authorization. User actions also enter the existing bounded activity history.

## Recovery and evidence

A [disposable queue rehearsal](TEAM-REPLAY-DRILL.md) exercises a restricted database login, an actual public worker, recorded attempt resources, a generated review flag and receipt recovery without connecting to an existing tenant.

- Claims use PostgreSQL row locks. Computation runs after the transaction closes. A 90-second database lease is renewed every 15 seconds. On cancellation, loss of ownership or failed renewal the worker stops the child. A stale or expired token cannot write back. A worker interrupted by a shutdown returns the job to the queue up to three attempts. Input errors and numerical differences remain visible as failures without retry.
- Check the source digests in `server/replay-source.json` in code review before releasing a new Python implementation. The method pin also covers the reference fingerprint, scope, manifest and time limit. A changed source file stops the worker. Deploy the release and its dependencies together. These source hashes do not attest to an operating system or an entire Python environment.
- Back up the PostgreSQL database with the existing team service. Keep the public caches and executable environment separate. Before restoring, stop workers on both systems and isolate the old database. Revoke old sessions and ensure the old database cannot accept new writes. Test a parallel restore in a disposable database. An interrupted job whose lease expires becomes eligible for a fresh attempt. Review repository pins and outstanding decisions before enabling a replacement worker.
- Run `node --test --test-concurrency=1 tests/accounts.test.mjs tests/replay-worker.test.mjs` with the PostgreSQL fixture enabled. With `CHB_ANNOTATIONS_DIR` and `REPLAY_PYTHON` set, the team test executes the actual isolated annotation computation. It also tests competing claims, stale writes, revocation, rejection of self-review, deleted projects and a fresh database restore. For the browser path, run `CEREBRO_TEST_REPLAYS=1 python tests/accounts-browser.py` with the same two variables and Playwright Chromium installed.

The pilot has been exercised on disposable local PostgreSQL. A production tenant, durable cross-region recovery, central identity enrollment, staff review and a real operations budget still require separate evidence.
