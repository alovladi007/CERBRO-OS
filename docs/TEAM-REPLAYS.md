# Reproducing public analyses as a team

This optional PostgreSQL pilot attaches a reproducibility check to a particular team project revision. The worker recomputes a public analysis from a local, checksum-verified cache. It never evaluates the team's project, a browser upload, a submitted script or a URL. A match covers the complete aggregate reference in this release. Interpretation, independent scientific replication and clinical qualification are separate questions.

## What is available

| Method | Input and expected result | Worker limits per attempt |
| --- | --- | --- |
| `chb-annotations` | [CHB-MIT text summaries](EVENT-REVIEW.md), including the published disagreements and untimed cases | 90 CPU seconds, 300 elapsed seconds, 512 MiB address space |
| `neonatal-agreement` | [Neonatal observer agreement](NEONATAL-AGREEMENT-RESULTS.md), using the release’s corrected observer A table and comparing all four Zenodo label files | 180 CPU seconds, 600 elapsed seconds, 2 GiB address space |
| `eeg-integrity` | [EEGMMIDB unilateral imagery](EEG-RELIABILITY.md), 327 recordings and the original routing controls | 3,600 CPU seconds, 7,200 elapsed seconds, 4 GiB address space |
| `eeg-archive` | [Complete EEGMMIDB](EEG-RELIABILITY.md), 1,526 recordings including those same 327. The same two runs supply the routing controls. | 3,600 CPU seconds, 7,200 elapsed seconds, 4 GiB address space |

All methods use one numerical thread on Linux. The limits are ceilings. Run one worker per provisioned CPU slot and use a container or host memory limit and private scratch space. The worker uses no cloud API, GPU, remote download or external scheduler. Elapsed time, CPU time and peak process RSS in KiB cover the successful invocation. They exclude cache construction, failed attempts and queue time. There is no provider bill or price estimate in the receipt.

For a bounded operator pilot, enable [private attempt accounting](REPLAY-ACCOUNTING.md)
before claiming work. This optional worker ledger records failures and retries separately,
checks receipt coverage offline and can apply an operator-supplied rate per CPU-hour.
Team receipts and permissions stay unchanged.

## Operator setup

1. Use the [PostgreSQL deployment instructions](SYNC.md) and run the server and worker from the same reviewed release. The default file pilot cannot run team replays. Set `REPLAY_METHODS=chb-annotations` on the PostgreSQL server to expose only the annotation check. A comma-separated list such as `chb-annotations,neonatal-agreement,eeg-integrity,eeg-archive` exposes all four. Leave the setting unset to hide the API and controls.
2. Prepare the pinned public cache outside the checkout, outside the web root and outside shared storage served by the app. Follow the dataset instructions above. The root must be private to the operator, mode 0700. For EEG use the versions recorded in the release report, including NumPy and MNE. The worker refuses a partial or mismatched release. Both EEG methods read the same private root. The archive method requires all 1,526 source EDFs. The streaming audit ledger cannot replace raw sources on this worker. The two options have distinct pins. Existing imagery jobs retain their original pin.
3. Run the worker as an unprivileged Linux account with the same source checkout and private working space. Use a dedicated database login with only connect, schema usage and SELECT and UPDATE on `cerebro_replays`. Provision its `DATABASE_URL` in the process environment via the credential manager. The worker does not need the sync encryption key, the API account role, the user tables or access to the project contents. The Python child receives a short, fixed environment without database credentials. Restrict network egress at the host to PostgreSQL for the supervisor and disable it for the analysis process.
4. Point `REPLAY_PYTHON` to the absolute path of the review environment's Python executable. Use the canonical absolute directory `REPLAY_CHB_DIR` for annotation text, `REPLAY_NEONATAL_DIR` for the four neonatal label files and `REPLAY_EEG_DIR` for EEG. The neonatal method requires Python 3.12, NumPy 2.3.5 and SciPy 1.17.0. It checks the entire released result, including the bootstrap summaries. Its input fingerprint covers the published label file hashes. No EEG waveform is opened. Set the worker's `REPLAY_METHODS` to the methods it can perform. Run `node scripts/replay-worker.mjs --once` for one claim or omit `--once` under a process supervisor. A successful exit without output in single-claim mode means no compatible job was available.
5. Verify the health of the server and the worker separately. A queue that remains pending can indicate a missing compatible worker, expired input availability or a release mismatch. Stop accepting new submissions before removing a worker release. Leave its worker active until pending jobs finish, or cancel old jobs and explicitly request the new release. There is no automatic reinterpretation of a queued method after an update.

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
