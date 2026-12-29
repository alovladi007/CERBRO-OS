# Rebuilding the development checkpoints

Use the [frozen design](EEG-DEVELOPMENT-REBUILD-PLAN.md) at [c106407](https://github.com/alovladi007/CERBRO-OS/commit/c106407ed58eebcc00c74fbeb8e183c330597aff). This exercise repeats training from the 60 development participants. It yields no estimate of performance on new participants. The two published runs remain distinct.

## Run a fold

Use the CPU-only Linux environment described in the [rehearsal](EEG-RESTART-REHEARSAL.md). Set `DEV` to the absolute path of the verified development archive, `PRIOR` to the retained rehearsal directory, `WORK` to an empty private directory and `COPY` to a new sibling directory name. Place all four outside Git on a private filesystem. Use canonical paths and owned directories with mode 0700. Set `CPU` to an available logical processor. Confirm capacity before starting or resuming.

```sh
umask 077
taskset -c "$CPU" python -I -B scripts/eeg_development_block.py "$DEV" "$WORK" 1 --initialize --seconds 2400
```

Initialize folds 1 through 5 exactly once each. A fold has ten matched pairs, one seed per pair, with 40 epochs in each of two training windows. Each process uses one CPU thread and takes nonblocking directory locks. Multiple folds can share the same read-only development archive. Their checkpoint directories must be separate. A successful pause after an epoch returns 1 with a valid block receipt and the counters. Examine stderr and the receipt before treating an exit as a planned pause.

A hard stop may leave a complete epoch with no timing receipt. Preserve the directory and check the last counters using the same command without `--initialize` or a training budget. Stop on any discrepancy or unexpected file. A clean check with zero new epochs allows a restart.

```sh
taskset -c "$CPU" python -I -B scripts/eeg_development_block.py "$DEV" "$WORK" 1
taskset -c "$CPU" python -I -B scripts/eeg_development_block.py "$DEV" "$WORK" 1 --seconds 2400
```

For a bounded handoff of all five initialized folds, use the [serial session controller](EEG-DEVELOPMENT-SESSION.md). It starts in inspection mode, checks a pinned progress file and keeps its private log separate from the fold directories.

## Audit and replay

Wait until every fold is finalized. Keep the original private checkpoints and rehearsal intact. The join takes the existing locks, requires the exact software and source fingerprints, and rejects missing, duplicate, unexpected or conflicting inputs. It checks assignment, batch counts, selection metadata and per-fold timing records. The first command below gathers all 100 selected files into a new directory using the existing recovery procedure. The second command verifies that copy against all five originals and repeats both independent loss calculations. No operator can pass the check with only a prior result JSON.

```sh
taskset -c "$CPU" python -I -B scripts/eeg_development_join.py "$DEV" "$WORK" "$PRIOR" "$COPY" > "$PRIVATE/join-first.json"
taskset -c "$CPU" python -I -B scripts/eeg_development_join.py "$DEV" "$WORK" "$PRIOR" "$COPY" --verify > "$PRIVATE/join-second.json"
cmp "$PRIVATE/join-first.json" "$PRIVATE/join-second.json"
```

Use a new private log directory for `PRIVATE` and check every exit status. A failed replay can leave the joined copy for investigation. Use `--verify` to recheck an existing copy. Never substitute a previous publication's checkpoints. The archive-set digest covers private checkpoint filenames and byte digests in sorted order. It identifies the particular copy. Another valid training run can differ in file encoding or numerical results.

The earlier continuous and restarted fits are rechecked against their own receipts. Then the independently rebuilt pre-cue selection at seed 6100 must match that reference in selected epoch, binary64 loss, state digest and all 21 saved tensors. Each selected network's validation loss must agree within the predeclared absolute tolerance of 1e-12 for PyTorch and 1e-6 for NumPy. A discrepancy prevents a successful report. No held-out file is an input.

Each fold reports epochs with and without timing data. CPU time, the sum of block durations and the largest measured process memory refer only to completed receipts. The durations of overlapping workers cannot be added to estimate elapsed time. The largest individual process observation does not measure combined peak usage. Inspect host records separately. A hard interruption can leave a gap even when the saved epoch is intact. Never estimate missing timings from later receipts.

The resulting aggregate verifies the development run. Scoring requires the separate [evaluation protocol](EEG-ENCODER-PROTOCOL.md), authenticated cohort inputs and matched reference results. Reusing the same trials does not add evidence from another site.
