# Resuming an interrupted EEG rebuild

The [serial controller](../scripts/eeg_development_session.py) gives one operator a bounded way to run the existing [development rebuild](EEG-DEVELOPMENT-REBUILD.md). It requires all five folds to have already been initialized. It never initializes, deletes, retries, joins or scores. The [frozen design](EEG-DEVELOPMENT-REBUILD-PLAN.md), fold reader, training code, numerical environment and join remain unchanged.

## Before opening a session

1. Pause all writers. After any hard stop, first use the zero-budget per-fold check in the rebuild instructions. Verify the last saved epoch, folder binding and receipt history. Keep failed and partial attempts.
2. On the approved Linux host use the pinned CPU-only Python 3.12.16 interpreter. Set `CPU` to one available logical CPU and `PY` to the absolute virtual environment interpreter path. Set `DEV` and `WORK` as described in the rebuild instructions. Keep both and a new empty history directory outside all checkouts, with private ownership, 0700 directories and 0600 files.
3. Run the [progress reader](../scripts/eeg_development_progress.py) with all folds paused. Review the signed-off design, counts, unfinished slots, timing gaps and decision. Exit 2 requires a valid canonical report to mean unfinished work. Preserve its exact SHA-256 digest separately. The expected value covers **the whole file including its final newline**. The internal `sha256` field covers the body alone and cannot be substituted.

```bash
umask 077
set -C
taskset -c "$CPU" "$PY" -I -B scripts/eeg_development_progress.py "$DEV" "$WORK" > "$PRIVATE/before.json"
sha256sum "$PRIVATE/before.json"
```

Use a previously unused destination for each report. A digest is a change detector. It cannot establish who created or approved the file. The [published snapshot](EEG-REBUILD-RESTORE-PROGRESS.json) belongs to one earlier pause and is unsuitable as a pin for a later state.

## Inspect before training

Set `APPROVED` to the independently retained digest. Inspection is the default.

```bash
mkdir -m 700 "$HISTORY"
taskset -c "$CPU" "$PY" -I -B scripts/eeg_development_session.py \
  "$DEV" "$WORK" "$HISTORY" --progress-sha256 "$APPROVED"
```

Read `summary.json` together with the exit status and the exact inspection output. The controller verifies all five folds. The first priority is a saved 40th epoch awaiting finalization. Otherwise it picks the fold with the fewest remaining epochs and then the smaller fold number. It preserves the seed and window order within every fold. A read-only inspection returning `inspection-only` has run no training.

For a verified incomplete state, use an empty second directory and the same pin if nothing has changed. This example requests one five-minute block.

```bash
mkdir -m 700 "$NEXT_HISTORY"
taskset -c "$CPU" "$PY" -I -B scripts/eeg_development_session.py \
  "$DEV" "$WORK" "$NEXT_HISTORY" --progress-sha256 "$APPROVED" \
  --blocks 1 --seconds 300 --wait 120
```

Each session can request at most 24 blocks, each 60 to 1,800 seconds. The frozen driver stops at epoch boundaries. Startup, the final epoch and validation can extend a block beyond the budget. The supervisor allows up to 240 extra seconds per child. Admission waits apply separately to each inspection and each block. They do not count as training time.

The default preflight takes six samples two seconds apart, requiring stable host out-of-memory counts, at least 512 MiB free on both storage volumes and 2,048 MiB available memory before fitting or 1,280 MiB before inspection. A lower threshold cannot reserve memory. Host counters may omit container limits. Use a separate resource allocation when other tasks compete for the same memory or volume. The controller checks host memory, storage, elapsed time and cancellation while the child runs. It requests termination before using a forced stop. A forced stop may still leave an intact epoch without a timing receipt.

## Interpret the result

| Exit | Summary | Meaning |
| --- | --- | --- |
| 0 | `join-review` | All selected fits and final block receipts are present. Run both independent join checks next. |
| 2 | `inspection-only` or `block-budget` | Verified state with remaining work. Review the next proposed fold and the newest progress digest before starting a new session. |
| 2 | `no-admission` or `cancelled` | The controller did not start the next operation. A null latest digest means even the initial inspection did not finish. |
| Other, missing or inconsistent | No usable summary | Keep all files. Stop and review the per-fold checks, resource history and progress output before continuing. |

The private journal keeps launch and exit records, stdout and stderr and a separate verified record after each accepted block. A training exit of 1 is accepted only with the exact paused receipt and a matching independent inventory. All other folds must remain byte-identical in the progress report. The controller reconciles checkpoint counters, block count, measured epochs, CPU milliseconds, elapsed milliseconds and peak process memory. Missing timing stays missing. A transition with no added epochs is accepted only when finalizing a saved epoch 40.

Controller instances using the same development archive take an exclusive lock on that file. The frozen tools take their own nonblocking directory locks. The controller checks file identities around inspections and again after waiting to train. These checks cannot exclude an uncooperative writer between operations. Keep every external writer paused. Journal entries can contain private diagnostics. Keep them outside the repository.

Run `python -I -B tests/test_eeg_development_session.py` for the 14 public and generated checks, including resource stops and unverified child exits. These tests train no networks. Only a successful [two-pass join](EEG-DEVELOPMENT-REBUILD.md) can establish the premises for the separate [cohort replay](EEG-COHORT-REPLAY.md).
