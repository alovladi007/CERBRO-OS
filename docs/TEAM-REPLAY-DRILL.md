# Local team replay and receipt recovery

Run one of the [published worker methods](TEAM-REPLAYS.md) from an authorized local cache. The drill creates a new PostgreSQL cluster, generated accounts and a temporary team project. It uses the actual claim, lease, worker, review, accounting and backup paths. The script does not connect to an existing service or read a project from the researcher's workspace. It tests database-level behavior with generated identities. For login through a browser, use the [separate account rehearsal](OIDC-RECOVERY.md).

## What ran

The following are individual measurements on a shared Linux host on December 29, 2026. Host load, package import time and cache state affect these numbers.

| Public method | Attempts | Queue submission to result | Successful analysis wall time | Successful analysis CPU | Peak process RSS | Database receipt restore |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CHB-MIT text summaries | 1 | 965 ms | 819 ms | 309 ms | 16,640 KiB | 648 ms |
| EEGMMIDB imagery, 327 EEG recordings | 2 | 115,964 ms | 114,435 ms | 74,894 ms | 182,524 KiB | 2,032 ms |
| Neonatal labels, 1,208,475 ratings | 2 | 8,470 ms | 7,640 ms | 5,002 ms | 67,444 KiB | 353 ms |

Each final invocation reproduced the complete published aggregate for its method, including its exact fingerprint. The restored job matched its previous method, project fingerprint, attempts, result, flag and reviewer key. No money or price was inferred. These were three jobs on different inputs. They do not establish production throughput, availability or recovery objectives.

For the two interrupted runs the supervisor requested cancellation 250 milliseconds after starting the first invocation. The recorded CPU before cancellation was 337 microseconds for imagery and 156,045 microseconds for neonatal labels. A signal during startup does not demonstrate interruption midway through an analysis. The database worker login reconnected and passed its checks in 307 and 338 milliseconds respectively. These times exclude retry computation. A retry starts the public method from its beginning. For epoch-boundary training recovery use the [separate model drill](EEG-RUN-RESTORE.md).

A fourth job repeated the imagery replay with the abort requested after ten seconds. The interrupted child consumed 7,044,647 microseconds of CPU. The replacement worker reconnected and repeated the login checks in 512 ms. It reproduced the complete 327-recording report. Submission to verified result took 174,168 ms, of which the successful invocation used 163,143 ms wall time, 95,872 ms CPU and 183,440 KiB peak process RSS. Restoring the receipt took 1,254 ms. [The recorded aggregate](TEAM-REPLAY-INTERRUPTION.json) contains no project, account or job identifier. These are the same source recordings as in the earlier imagery exercise.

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

The `--interrupt` flag exercises the startup path. For the two longer EEG methods, `--interrupt-after-10s` postpones the abort request by ten seconds. If an invocation finishes first the interruption requirement fails. Omit both flags for a single uninterrupted attempt.

A successful invocation prints a small aggregate on stdout. A failed public input is recorded as a failed job and the script returns exit status 2, even if restoring the failure record succeeded. A prerequisite, authorization, receipt or restore failure also returns 2 and suppresses the summary. Never infer a successful replay from the presence of a JSON file alone.

## Checks and boundaries

- The login used for computation has explicit grants on just the operational columns of the queue. Separate statements check that reads of the project, user and requester are denied, as are edits to the verdict and method and deletion of jobs. The analysis receives no database credential.
- Generated owner, editor, viewer and nonmember identities test duplicate submissions, visibility and decisions. The requester cannot self-review. The generated editor flags the result for investigation and the API rejects a second decision. The rehearsal records no human endorsement.
- The private accounting ledger must match the attempt count and cover all starts, finishes and CPU measurements. The successful child measurement and the accounting supervisor have different timing boundaries. A result must match the complete installed reference before the queue can be marked verified.
- The fixture creates a second disposable database, uses pg_dump and pg_restore, then compares the material receipt columns. The timer includes database creation. It excludes restoring the research inputs and credentials, measuring off-site durability or enrolling a real partner. The fixture disables fsync and is unsuitable for durability tests. It removes the cluster and accounting directory at the end.

Run the generated failure and permissions checks locally with `node --test --test-concurrency=1 tests/team-replay-drill.test.mjs tests/replay-accounting-postgres.test.mjs`.
