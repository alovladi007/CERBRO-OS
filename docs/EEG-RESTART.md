# Resume EEG work after an interruption

The reviewed results and source live on the
[EEG research branch](https://github.com/alovladi007/CERBRO-OS/tree/research/eeg-cross-task-validation).
Use that branch when restoring this work. The repository's default
branch can point elsewhere. Check for newer commits before starting
a new analysis or pushing from a second checkout.

## What survives

* A fresh checkout contains the app, tests, aggregate study results,
  acquisition code, input checksums and analysis plans. It can display
  results even when the original data are unavailable.
* Keep public recordings, per-trial features and the private replay
  directory outside Git. Use a persistent, trusted filesystem that
  supports POSIX directory locks and hard links. Temporary workspaces
  can disappear when a session disconnects.
* Each verified report is installed separately. A stopped fit repeats
  only that report. The runner rechecks earlier results and never
  replaces a conflicting report. This cannot restart the chat or
  restore a deleted private directory.

## Run an analysis

Use Node 20 or later, Python 3.12 and the [scientific environment](../scripts/requirements-transfer.txt).
Start in the repository root. Existing cache locations may be substituted
for the example paths. The source and reports folders must be distinct.

```sh
umask 077
P="$HOME/cerebro-replay"
mkdir -p "$P"
python scripts/replay_eeg.py graz "$P/graz" "$P/results" --fetch --limit 2
python scripts/replay_eeg.py graz "$P/graz" "$P/results" --status
```

Repeat the first command until the top-level `complete` flag is true.
Each invocation with `--fetch` processes at most the requested number
of missing source files. The final batch starts the remaining reports.
To start from existing reductions offline, omit `--fetch`. The status
command checks checkpoints and report contents without downloading or
fitting. An empty motor cache requires a pinned release index before
offline verification. First use `--fetch` to acquire it, or collect
existing caches using the [collector](CROSS-TASK-RESULTS.md#combine-work-from-interrupted-sessions).

| Group | Required inputs | Verified outputs |
| --- | --- | --- |
| graz | 18 Graz 2b feature checkpoints | Five-session calibration and matched training |
| imagery | 327 unilateral imagery reductions | Log-covariance PCA |
| motor | 1,526 PhysioNet reductions, including the imagery subset | PCA, main movement study and all four history-balanced comparisons |
| position | Same full motor cache | Cross-mode run-position grid |
| position-refits | Same full motor cache | Run-position training and test resampling for each instruction pair |
| refits | Same full motor cache | Original transfer refits and history-balanced transfer refits, separated by instruction pair |

```sh
python scripts/replay_eeg.py imagery "$P/motor" "$P/results" --fetch --workers 2 --limit 25
python scripts/replay_eeg.py motor "$P/motor" "$P/results" --fetch --workers 4 --limit 100
python scripts/replay_eeg.py motor "$P/motor" "$P/results" --status
python scripts/replay_eeg.py refits "$P/motor" "$P/results"
python scripts/replay_eeg.py refits "$P/motor" "$P/results" --status
```

Use the same motor cache for both commands to reuse the imagery subset.
The imagery group's top-level completion concerns that subset only. Its
nested cache count describes the whole PhysioNet release. Parallel
writers to the same output directory or reduction cache are rejected.
Do not mix acquisition tools on the same directory while a run is active.

The verifier compares the full aggregate structure using absolute numeric
tolerance 10⁻¹². Run the optional `refits` group to include the training bootstrap.
Use `position` and `position-refits` for the [run-position study](RUN-TRANSFER-RESULTS.md).
Each report has its own checkpoint. The verifier does
not authenticate an untrusted cache. For a fresh independent run,
use **new** source and report directories. A preserved report is evidence of
a previous run, not a fresh fit. To compare a single aggregate externally,
use `node scripts/check-eeg-replay.mjs pca "$P/results/pca.json"` with
one of the keys `position`, `position-unilateral`, `position-bilateral`, `pca`, `movement`, `history`, `calibration`, `matched`,
`unilateral`, `bilateral`, `balance-unilateral` or `balance-bilateral`.

## Offline previews

```sh
python scripts/eeg_preview.py graz-b "$P/calibration.html"
python scripts/eeg_preview.py cross-task "$P/movement.html"
```

Each command creates a new standalone HTML file from checked-in sources.
The browser can compare and export study results locally. See the
[calibration](GRAZ-B-RESULTS.md), [matched training](GRAZ-B-MATCHED.md),
[PCA](COVARIANCE-PCA-RESULTS.md) and [movement](CROSS-TASK-RESULTS.md)
notes for methods, limitations, source attribution and other checks.

## Collect completed reports from different runs

If a private workspace stops between fits, reuse any complete reports you
already have. The collector accepts the same group names as the
replay command. The first folder is the destination and all remaining
folders are trusted, private inputs. Stop any writers first.

```sh
umask 077
python3 scripts/collect_eeg_reports.py refits "$P/results" "$P/first-run" "$P/second-run"
python3 scripts/replay_eeg.py refits "$P/motor" "$P/results" --status
python3 scripts/replay_eeg.py refits "$P/motor" "$P/results"
```

The collector locks all folders and checks each recognized JSON report
against the research branch's published aggregates. Even a duplicate must
pass. It checks staged copies again before installation, leaves existing
files in place and ignores unrelated files. A failed validation prevents
installation. After an interrupted installation, rerun the same command.
The collector requires only Node and the Python standard library.

`allReportsPresent` describes the reports alone. The status command also
checks the source cache. The last command recomputes missing reports only.
Each incomplete report must start again from its first draw. A verified
copy records earlier work and does not count as a fresh computation.

## Rebuild a full development fold in an isolated directory

The [December 29 plan](EEG-DEVELOPMENT-REBUILD-PLAN.md) uses a new private folder for each of five disjoint training blocks. Only use the trusted, pinned development cache, including the private parent directory. Keep the output outside the checkout. These commands require the release CPU environment and the original 15-source fingerprint. The block script invokes the existing training scheduler and frozen checkpoint reader. It does not load any test cohort.

```sh
umask 077
mkdir -m 700 "$P/rebuild"
python -I -B scripts/eeg_development_block.py "$P/dev.npz" "$P/rebuild" 1 --initialize --seconds 3600
python -I -B scripts/eeg_development_block.py "$P/dev.npz" "$P/rebuild" 1
python -I -B scripts/eeg_development_block.py "$P/dev.npz" "$P/rebuild" 1 --seconds 3600
```

Choose a fold from 1 through 5. Use absolute canonical paths. Initialize a new fold once. A zero budget audits it, and a positive budget enables fitting until an epoch boundary after the deadline. A training block returns 1 when it pauses short of ten complete pairs. Inspect the structured result and distinguish a pause from an exception. The next block rechecks the source and checkpoint identity before resuming. A verified snapshot at epoch 40 does not count as a completed model until selection and loss checks finish. A mismatch or unexpected temporary file requires inspection. Do not delete a source checkpoint to get past a discrepancy.

Each folder has an independent lock. Run at most one process per fold, one numerical thread per process. Choose concurrency for the available memory and CPU budget. After all five finish, verify the full set with the structural, recovery, PyTorch and NumPy readers under the rebuild plan. The summary reports wall and CPU times per invocation and peak process RSS. Separate invocations can overlap. Adding their elapsed times cannot establish the elapsed duration of the rebuild.
