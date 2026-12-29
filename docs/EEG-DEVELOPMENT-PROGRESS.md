# Planning the remaining EEG development work

Use this read-only inspection between training blocks in the
[five-fold development rebuild](EEG-DEVELOPMENT-REBUILD.md). It checks
all five initialized folds of one paused workspace. It reports training
progress only. The older two publications, the 91-fit replay, the
single-slot restart and the held-out evaluation are separate exercises.

## Take a snapshot

Stop all training, scheduling, recovery and join processes for this workspace.
Preserve any crash evidence. Use a trusted Linux host with the [pinned
environment](EEG-RESTART-REHEARSAL.md), one logical CPU and an authorized
development cache. The inspector imports NumPy for the original readers and
checks the installed package versions without loading a Torch network.

Set `DEV` to the ordered 2,692-trial development cache and `WORK` to the
directory containing exactly `fold-1` through `fold-5`. Use canonical
absolute paths outside the checkout. Use owned 0700 directories and private
regular files with one link. Select a new filename outside the five-fold
workspace in a separate, private `PRIVATE` directory. Do not place a
snapshot, log or the older run ledger inside the rebuild. The frozen
directory checks reject added artifacts.

```sh
umask 077
set -C
status=0
taskset -c "$CPU" python -I -B scripts/eeg_development_progress.py "$DEV" "$WORK" > "$PRIVATE/progress.json" || status=$?
printf 'Inspection exit code %s\n' "$status"
```

| Exit | Interpretation |
| --- | --- |
| 0 | All 100 selected fit files, 50 pairs and five final receipts passed these inventory checks. Proceed to the [independent join and verification](EEG-DEVELOPMENT-REBUILD.md#audit-and-replay). |
| 2 | A planning report is available. Inspect remaining work and gaps. This includes a workspace with all fits present and a missing final receipt. |
| Other | Disregard the output. Stop on an active lock, layout issue, changed input, conflicting receipt or failed archive check. Preserve the originals for inspection. |

The script never initializes, resumes, repairs, copies, scores or deletes a
model. It takes nonblocking locks on the root and all five pairs of fold
and checkpoint directories before inspecting any fold. Cooperating locks
cannot stop another process that ignores them. The script compares the
private file inventory before and after the checks. The console report
omits its internal file digests, private paths, timestamps, selected
epochs, losses, state arrays, predictions and participant information.

## Read the report

One public start number denotes two tasks, `pre` and `post`, on either
side of the cue. Fold 1 owns 6100–6109 through fold 5 at 6140–6149. Only
these public protocol positions identify unfinished tasks. Each fold must
follow the frozen scheduler order from an empty workspace. A second
checkpoint, a skipped task or both a completed and an interrupted image
for one task stops inspection.

- **Finalized fits** count selected archives that pass the frozen file,
  state, identity, fold and batch checks. Each represents 40 training
  epochs even if an earlier epoch was selected. Only two finalized
  windows for the same start make a pair.
- **Checkpoint epochs** are saved work toward the next fit. An interrupted
  image at epoch 40 still requires finalization. It adds zero training
  epochs to the remaining budget and adds one unfinished fit. The
  `missing` array lists only windows with neither a selected archive nor
  a checkpoint. The separate `checkpoint` field gives any unfinished window
  with saved work.
- **Remaining epochs** equal 4,000 minus 40 per finalized fit and minus
  saved checkpoint epochs. A zero value alone cannot establish readiness.
- **Timing gaps** cover saved epochs outside completed block receipts.
  `tailGapEpochs` identifies the portion since the last receipt, or all
  saved work when there are no receipts. Earlier gaps make up the rest.
  Missing measurements remain unknown. Time and peak fields are null for
  folds with no receipts. Durations include only recorded blocks. Summed
  durations of parallel blocks cannot measure elapsed wall time or
  simultaneous peak memory.
- **Same-epoch gaps** flag a transition from a terminal checkpoint to a
  selected fit without a receipt covering that finalization. The [frozen
  join](../scripts/eeg_development_join.py) requires unchanged status
  between receipts at equal epoch counts. A gap can therefore block the
  join even with no missing training time. Preserve the discrepancy.
  Never invent a receipt, remove an earlier receipt or rewrite a checkpoint.
- **Candidate for join** requires all finalized pairs and final receipts
  with no such conflicts. Earlier epochs without timing remain visible.
  The independent join verifies the archive set, restart comparison and
  the selected validation losses. Scoring has its own separate gates.

## Inspect remaining work locally

Open **Research laboratories → Study inventory → Which paired starts
remain?** at `#research-labs/study-inventory`. The fold selector shows
the public training design even before a file is loaded. Every window
starts as uninspected. The earlier nine-fit rebuild and 91-fit replay
remain separate. Neither supplies a missing window here.

Choose one original progress JSON and select **Inspect progress**.
Check the fold counts, then choose a fold to see each missing window,
interrupted checkpoint and unfinished pair. Expand **Timing evidence**
to see receipt coverage and compare the displayed digest separately.
**Save remaining work** creates a reduced planning list. That export
cannot be reopened as a source snapshot or supplied to the completed
development inspector. Changing files or clearing the snapshot resets
the results immediately. The view sends no file and saves no project data.

The browser needs only the original compact UTF-8 JSON with its final LF
(up to 16 KiB). Its `sha256` is the digest of the compact sorted JSON
without that field or the final LF. The digest detects changes against a
known value. Anyone can recompute it. These checks cannot authenticate a
workspace, distinguish a copied archive from a regenerated identical one,
prove chronology or authorize a test evaluation. The frozen bindings
identify the design and development data. They do not provide a unique
execution ID. Never merge snapshots from separate runs.

Run the small generated suites with
`python -I -B tests/test_eeg_development_progress.py` and
`node --test tests/encoder-progress.test.mjs`. The first exercises
archive checks on generated tensors with a mock training loader.
The second checks the report format and planning arithmetic. The
browser fixture in `tests/encoder-progress-browser.py` generates its
own snapshot. None measures a research outcome.
