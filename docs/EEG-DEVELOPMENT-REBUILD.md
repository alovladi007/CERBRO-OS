# Rebuilding the development checkpoints

Use the [frozen design](EEG-DEVELOPMENT-REBUILD-PLAN.md) at [c106407](https://github.com/alovladi007/CERBRO-OS/commit/c106407ed58eebcc00c74fbeb8e183c330597aff). This exercise repeats training from the 60 development participants. It yields no estimate of performance on new participants. The two published runs remain distinct.

## December 29, 2026 result

**All 100 fits passed both validation checks.** The [five-fold inventory](EEG-DEVELOPMENT-COMPLETE.json) has 50 before-cue fits, 50 after-cue fits, ten pairs per fold, 4,000 completed epochs and no remaining slots. Only the original 60 development participants and 2,692 trials contributed to training and model selection. The earlier nine-fit rebuild and the December 23 and 24 publications are separate runs.

Two independent processes produced the same [joined development report](EEG-DEVELOPMENT-JOIN.json), SHA-256 `7472a20712f127c23413b4702cb4a7b2b0472a7e13b4a125d35a009fed69b646`. The maximum absolute errors in the selected validation losses were 2.22 × 10⁻¹⁶ for PyTorch and 7.22 × 10⁻⁹ for NumPy. Both are below the prespecified tolerances. The independently trained before-cue model for seed 6100 matched the rehearsal's epoch, loss, state digest and 21 tensors.

| Fold | Fits | Pairs | Epochs timed | Epochs without timing | Recorded CPU seconds |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 20 | 10 | 398 | 402 | 1,599.809 |
| 2 | 20 | 10 | 800 | 0 | 3,810.500 |
| 3 | 20 | 10 | 111 | 689 | 497.328 |
| 4 | 20 | 10 | 727 | 73 | 2,768.685 |
| 5 | 20 | 10 | 580 | 220 | 2,320.435 |
| Total | 100 | 50 | 2,616 | 1,384 | 10,996.757 |

Training resumed from verified checkpoints after process interruptions and a workspace outage. Some epochs were saved without a completed block timing record. The recorded CPU time of 3.05 hours is partial. Summed measured block duration was 12,683.412 seconds. Several blocks ran concurrently. The largest recorded block process used 559,292 KiB. Neither the total wall time nor the peak memory of concurrent processes can be inferred from these figures.

The join and verification took 113.611 and 132.191 seconds of elapsed time on one logical CPU per process. Each evaluated zero held-out people. The [cohort procedure](EEG-COHORT-REPLAY.md) requires separate repeated results before publishing any accuracy estimates. The [input attribution](EEG-ENCODER-RESULTS.md) and the original source terms continue to apply.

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
