# Local team replay and receipt recovery

Run one of the [published worker methods](TEAM-REPLAYS.md) from an authorized local cache. The drill creates a new PostgreSQL cluster, generated accounts and a temporary team project. It uses the actual claim, lease, worker, review, accounting and backup paths. The script does not connect to an existing service or read a project from the researcher's workspace. It tests database-level behavior with generated identities. For login through a browser, use the [separate account rehearsal](OIDC-RECOVERY.md).

## What ran

The following are individual measurements on a shared Linux host on December 29, 2026. Host load, package import time and cache state affect these numbers.

| Public method | Attempts | Queue submission to result | Successful analysis wall time | Successful analysis CPU | Peak process RSS | Database receipt restore |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CHB-MIT text summaries | 1 | 965 ms | 819 ms | 309 ms | 16,640 KiB | 648 ms |
| EEGMMIDB imagery, 327 EEG recordings | 2 | 115,964 ms | 114,435 ms | 74,894 ms | 182,524 KiB | 2,032 ms |
| Neonatal labels, 1,208,475 ratings | 2 | 8,470 ms | 7,640 ms | 5,002 ms | 67,444 KiB | 353 ms |
| Matched fMRI donor budgets, 121 sessions | 2 | 7,943 ms | 7,604 ms | 6,333 ms | 73,528 KiB | 255 ms |
| Neonatal observer intervals, 79 recordings | 2 | 17,313 ms | 15,350 ms | 8,960 ms | 62,672 KiB | 3,458 ms |
| CHB-MIT text summaries, interrupted and retried | 2 | 953 ms | 509 ms | 288 ms | 16,896 KiB | 504 ms |
| Water phantom motion, 24 digital transformations | 2 | 67,129 ms | 66,481 ms | 40,701 ms | 104,316 KiB | 617 ms |

Each verified receipt records a match to the complete published aggregate for its method, including its exact fingerprint. The restored job matched its previous method, project fingerprint, attempts, result, flag and reviewer key. No money or price was inferred. These measurements do not establish production throughput, availability or recovery objectives.

The first interrupted imagery and neonatal label receipts predate the timer field. Their recorded CPU before cancellation was 337 and 156,045 microseconds respectively. A signal during startup does not demonstrate interruption midway through an analysis. The database worker login reconnected and passed its checks in 307 and 338 milliseconds respectively. These times exclude retry computation. A retry starts the public method from its beginning. For epoch-boundary training recovery use the [separate model drill](EEG-RUN-RESTORE.md).

Another job repeated the imagery replay with the abort requested after ten seconds. The interrupted child consumed 7,044,647 microseconds of CPU. The replacement worker reconnected and repeated the login checks in 512 ms. It reproduced the complete 327-recording report. Submission to verified result took 174,168 ms, of which the successful invocation used 163,143 ms wall time, 95,872 ms CPU and 183,440 KiB peak process RSS. Restoring the receipt took 1,254 ms. [The recorded aggregate](TEAM-REPLAY-INTERRUPTION.json) contains no project, account or job identifier. These are the same source recordings as in the earlier imagery exercise.

The [donor and interval runs](https://github.com/alovladi007/CERBRO-OS/commit/35af265053447d6111ddd4ce38cea0f58562ed0d) used the two-pass methods. The first attempt stopped after a cancellation request scheduled for 250 ms. Reconnecting the restricted database worker took 32 and 158 ms respectively. Each retry had to match the second computation and the installed reference before review. The recorded interruptions consumed 201,937 and 16,625 microseconds of CPU. No uncertainty estimate or time guarantee follows from a single run.

### CHB-MIT interruption and separate incomplete runs

At 11:42:56 EST on December 29, 2026, the operator verified the [published drill implementation](https://github.com/alovladi007/CERBRO-OS/blob/7d0412e7f792233b8593d50a36382143e2241731/scripts/team-replay-drill.mjs) using the exported `drill('chb-annotations', true)` function and a disposable PostgreSQL 17.9 instance with password-authenticated loopback. The run used already-held text summaries only, with no download or EEG waveform analysis. The receipt SHA-256 is `6e1e7bc08ab6cbf1de269e43260521b120854a5070542f3ce8a7ce35da6bde17`.

The first attempt received a cancellation request scheduled for 250 ms and consumed 68,167 microseconds of CPU. Reconnecting the restricted worker took 50 ms. The two attempts together used 372,797 microseconds of recorded CPU, with a peak of 17,024 KiB across the attempt measurements. The table reports the successful analysis separately. The generated editor selected `investigate` and the restored receipt matched. The decision was automated, and billed cost remains unknown.

At 11:37 EST an earlier CHB-MIT command exited with code 2 and produced no receipt. Its cause is unknown. A separate water phantom motion drill was interrupted under memory pressure and also produced no receipt. Neither invocation can be counted as a verified result or an observed number of worker attempts. Both remain outside the receipt totals. Zero recorded failures in the supplied set therefore cannot establish that every invocation succeeded.

### Water phantom retry and restore

After the host reconnected, the operator ran a separate water phantom drill from 12:32:35 to 12:33:55 EST on December 29, 2026. It used the same unmodified [published implementation](https://github.com/alovladi007/CERBRO-OS/blob/7d0412e7f792233b8593d50a36382143e2241731/scripts/team-replay-drill.mjs). This drill produced one verified receipt with SHA-256 `76c4aa128101216dc0fa88dd2a7e0c4df407b73ae45e9f44bb3d08fba0e9059a`. The earlier interruption still has no receipt.

Within the completed drill, the worker received a cancellation request scheduled for 250 ms. That attempt used 83,625 microseconds of CPU. Reconnecting the restricted worker took 136 ms and the login checks passed. The retry reproduced the [water phantom motion report](EPI-MOTION-RECOVERY-RESULTS.md) in two passes over the same study inputs. Both attempts together used 42,008,480 microseconds of recorded CPU, with peak attempt RSS of 105,104 KiB. The successful analysis alone has the separate timing and memory figures in the table. The generated editor flagged the result for investigation. The restored receipt matched, with no human assessment or observed bill.

## Check the detached receipts

The [eight reports](TEAM-REPLAY-RECEIPTS.json) account for fifteen worker attempts and cover six of the seven methods. Each of those six has a verified retry. The two imagery reports and two CHB-MIT reports reuse their respective inputs. The full EEG archive still has no verified queue receipt. Reproducing an analysis outside the worker is a separate check.

The regression checks reconstruct both earlier sets from the first six and first seven reports in the same order and exact JSON format.

| Retained reports | Worker attempts | Methods with a verified report | Set SHA-256 |
| ---: | ---: | ---: | --- |
| 6 | 11 | 5 | `fe0f1f0790f66042bf7382671da010d7bdffea646f983e80571b7e6013e693e4` |
| 7 | 13 | 5 | `403857bebe05819d11aa0ff294feadf637f83dcfdb8823492913045ee15e53ca` |
| 8 | 15 | 6 | `e050e077e145d3132aa7662eabb5ecb9f3cc82f4845c1183c66daa9006a2eaee` |

```sh
node scripts/replay-drill-audit.mjs --published
node scripts/replay-drill-audit.mjs --expect-set e050e077e145d3132aa7662eabb5ecb9f3cc82f4845c1183c66daa9006a2eaee < docs/TEAM-REPLAY-RECEIPTS.json
node --test --test-concurrency=1 tests/replay-drill-audit.test.mjs tests/replay-drill-review.test.mjs
```

For a separate set, obtain its SHA-256 from a trusted independent record. Preserve all receipts in run order, including failed jobs. Wrap each as `{"sha256":"…","receipt":{…}}` in the `runs` array of the same schema. Compute an individual digest over the original two-space-indented JSON plus one trailing newline. The set uses the same UTF-8 format. Preserve key order. Supply the expected set digest and pipe those exact bytes to `--expect-set`. The operator accepts up to 128 receipts and 256 KiB in total.

The [checker](../scripts/replay-drill-audit.mjs) recomputes method pins and checks installed sources, timer fields, login checks, retry counts, generated team decisions, accounting and restore flags. Only the three exact earlier reports can omit the delay field. Matching records do not reconstruct a lost log or prove that an operator included every attempt. The elapsed time and CPU measurements have different boundaries. Avoid subtracting one from the other to infer a queue wait. The generated editor decision exercises a permission boundary. It conveys no human approval.

An invalid set returns exit status 1 without a report. A valid set containing a worker failure prints the failure and returns 2. A valid set with zero recorded failures returns 0. Always check `methodsWithoutVerifiedReport` and `missingRetryEvidence` separately. No exit status verifies production identity, backups at another site, fresh execution or a provider bill.

## Reproduce

From a development checkout, install the pinned Node and Python dependencies and PostgreSQL including matching dump and restore utilities. Use a trusted absolute path to the interpreter in its virtual environment. The fixture chooses a private local socket by default. If local sockets are unavailable, set `POSTGRES_TEST_TCP=1` for password-authenticated loopback on port 4703. Run only one fixture on that port at once. Choose a single method and set only its corresponding input root.

```sh
export POSTGRES_TEST_BIN=/absolute/path/to/postgresql/bin
export REPLAY_PYTHON=/absolute/path/to/venv/bin/python
export REPLAY_CHB_DIR=/private/path/to/chb-summaries
node scripts/team-replay-drill.mjs chb-annotations
export REPLAY_EEG_DIR=/private/path/to/eegmmidb
node scripts/team-replay-drill.mjs eeg-integrity --interrupt
export REPLAY_NEONATAL_DIR=/private/path/to/neonatal-labels
node scripts/team-replay-drill.mjs neonatal-agreement --interrupt
```

To repeat the water phantom drill, use a separate [EPI worker environment](TEAM-REPLAYS.md#two-pass-studies). Set `REPLAY_PYTHON` to its absolute interpreter path and `REPLAY_EPI_DIR` to the private directory containing the five verified objects. Run `node scripts/team-replay-drill.mjs epi-motion --interrupt`.

The `--interrupt` flag exercises the startup path. For the two longer EEG methods, `--interrupt-after-10s` postpones the abort request by ten seconds. If an invocation finishes first the interruption requirement fails. Omit both flags for a single uninterrupted attempt.

A successful invocation prints a small aggregate on stdout. A failed public input is recorded as a failed job and the script returns exit status 2, even if restoring the failure record succeeded. A prerequisite, authorization, receipt or restore failure also returns 2 and suppresses the summary. Never infer a successful replay from the presence of a JSON file alone.

## Checks and boundaries

- The login used for computation has explicit grants on just the operational columns of the queue. Separate statements check that reads of the project, user and requester are denied, as are edits to the verdict and method and deletion of jobs. The analysis receives no database credential.
- Generated owner, editor, viewer and nonmember identities test duplicate submissions, visibility and decisions. The requester cannot self-review. The generated editor flags the result for investigation and the API rejects a second decision. The rehearsal records no human endorsement.
- The private accounting ledger must match the attempt count and cover all starts, finishes and CPU measurements. The successful child measurement and the accounting supervisor have different timing boundaries. A result must match the complete installed reference before the queue can be marked verified.
- The fixture creates a second disposable database, uses pg_dump and pg_restore, then compares the material receipt columns. The timer includes database creation. It excludes restoring the research inputs and credentials, measuring off-site durability or enrolling a real partner. The fixture disables fsync and is unsuitable for durability tests. It removes the cluster and accounting directory at the end.

Run the generated failure and permissions checks locally with `node --test --test-concurrency=1 tests/team-replay-drill.test.mjs tests/replay-accounting-postgres.test.mjs`.

## Inspect the retained runs offline

Open **Overview → Replay and recovery → Which analyses survived a worker restart?** Choose a method to compare interruption delay, worker reconnect, wait for the result, restoration and CPU time. An unavailable receipt leaves all measurements unknown. A run without any interruption has no delay or reconnect observation. Two early retried runs lack the delay field and retain their measured interrupted CPU time.

Across the eight retained reports the worker accounted for 245.312845 CPU seconds in 15 attempts. Of that total, 7.571383 seconds belong to seven interrupted attempts. The peak of 183,440 KiB belongs to one attempt. The totals exclude unrecorded jobs and the database setup work. No estimate of monetary cost, service uptime, study quality or the probability of a successful retry can be inferred.

The EEG example above the selector is included once. The method choice changes only the displayed rows. Both downloads cover the full reviewed set. The browser checks the set digest, each individual digest and the installed method pins. The command line additionally checks the implementation files. Run the following from the reviewed checkout to reproduce the two exports. Save to a new private directory.

```sh
node scripts/package-replay-drills.mjs --check
node scripts/replay-drill-audit.mjs --published > "$PRIVATE/reviewed.json"
cmp docs/TEAM-REPLAY-RECEIPTS.json "$PRIVATE/cerebro-recovery-receipts.json"
cmp "$PRIVATE/reviewed.json" "$PRIVATE/cerebro-recovery-audit.json"
```

Keep unreviewed evidence separate. To prepare a later release, review the complete aggregate, revise the reviewed digest and run `node scripts/package-replay-drills.mjs` before regenerating the offline shell. Update the observed figures and regression tests with the new boundaries. The packaging step accepts only the pinned, verified set and rejects any failed report for presentation review.
