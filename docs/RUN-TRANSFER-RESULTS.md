# Does run position affect transfer between movement and imagery?

Open **Research laboratories → Compare motor tasks → Does it matter which
run we leave out?** Select a test group and a score. Use the nine buttons
or arrow keys to inspect the training runs, trial counts and paired errors.
Home and End move to opposite corners. The test group stays synchronized
with the other motor comparisons.

## Fixed-training results

In the primary comparison, 60 people contributed movement training data
and 41 different people contributed fists versus feet imagery test data.
The movement runs were 5, 9 and 13. The imagery runs were 6, 10 and 14.
Omitting movement run 5 and testing imagery run 6 compares the first
position in both modes. Omitting 9 or 13 while testing 6 leaves out a
different position. All models train on two runs per person.

| Omitted movement run | Imagery 6 | Imagery 10 | Imagery 14 |
| --- | ---: | ---: | ---: |
| 5 | **60.18%** | 60.64% | 55.53% |
| 9 | 59.59% | **57.45%** | 55.67% |
| 13 | 59.43% | 58.77% | **56.69%** |

Ordinary fitting scored 58.11% on average for the three matching positions
in bold and 58.27% for the other six cells. For each test position we
compared the diagonal cell with the mean of the other two estimates.
The three differences contributed equally within each person. Averaging
over people gave −0.16 percentage points. A paired 95% interval from
10,000 test-participant draws ranged from −1.34 to +1.07 points.

| Test instructions | Train → test | Ordinary, same | Ordinary, other | Ordinary difference (95%) | Balanced difference (95%) |
| --- | --- | ---: | ---: | ---: | ---: |
| Fists / feet | Movement → imagery | 58.11% | 58.27% | −0.16 (−1.34 to +1.07) | −0.67 (−2.08 to +0.64) |
| Fists / feet | Imagery → movement | 62.30% | 62.07% | +0.23 (−1.04 to +1.50) | −0.44 (−1.95 to +1.06) |
| Left / right | Movement → imagery | 58.60% | 58.91% | −0.32 (−1.71 to +1.08) | +0.50 (−1.07 to +2.05) |
| Left / right | Imagery → movement | 59.70% | 58.62% | +1.08 (−0.22 to +2.36) | −0.18 (−1.62 to +1.23) |

Differences use unrounded scores and percentage points. All eight intervals
include zero. Balancing the four non-first cue transitions during fitting
changed the primary difference by −0.51 points (−1.82 to +0.79). The
intervals above hold training fixed. Each cell weights both cue classes
equally within each person. The change in a cell is balanced minus ordinary.
The change in the top summary compares that effect across position groups.

## What changes when the training participants vary?

The [refit supplement](RUN-REFIT-PROTOCOL.md) was planned after the
fixed-training analysis. For each of the two instruction pairs, we drew
1,000 training and test samples with replacement, preserving the same
people across modes and across omitted runs within a draw. For each draw
we relearned both strategies in both directions for three omissions.
That makes 24,000 model fits. Each model scores all three test positions.

| Test | Ordinary difference, refit 95% | Balanced difference, refit 95% | Change in difference, refit 95% |
| --- | ---: | ---: | ---: |
| Fists / feet imagery | −2.26 to +2.18 | −2.19 to +1.91 | −2.43 to +2.31 |
| Fists / feet movement | −2.15 to +2.69 | −2.37 to +2.62 | −2.91 to +2.73 |
| Left / right imagery | −2.18 to +2.06 | −2.10 to +2.54 | −2.52 to +2.74 |
| Left / right movement | −2.54 to +1.77 | −2.63 to +2.04 | −2.66 to +2.77 |

For fists versus feet imagery under ordinary training, the same-position
difference was positive in 493 draws, negative in 506 and tied in one.
The observed −0.16-point difference remained small relative to the
variation across training and test samples. These results do not show a
reliable advantage from omitting the corresponding run. The change in
difference subtracts the ordinary contrast from the balanced contrast
within each draw. All entries are percentage points. The intervals for
individual grid cells still condition on the original training group.

## Interpretation and checks

The [analysis plan](RUN-TRANSFER-PROTOCOL.md) followed earlier studies
of this same cohort. The 36 cells reuse the same 7,494 held-out trials.
There were 43 test people in the left versus right comparison and 41 in
the fists versus feet comparison. The groups overlap. The number of
retained trials varies slightly by run. This design cannot isolate
practice, fatigue, visual processing, muscle activity or other sources
of variation. It does not establish equivalence or voluntary control.

Independent solvers matched the predictions for the ordinary and weighted
fits. Every omitted run also reproduced the corresponding within-mode
paired errors and scores in the [previous study](CROSS-TASK-RESULTS.md).
All training transforms and weights were learned from the two retained
training runs. No history or test labels entered the predictors.

## Reproduction

Use the [private cache and environment](EEG-RESTART.md) and a fresh output
folder for a new calculation. The runner checks the aggregate before
installing it. Compare `position.json` under **Methods and reproducibility**
or use the commands below. The **Export run study** button saves the grid
and both refit summaries in one JSON file. The read-only endpoint
`/api/v1/eeg/run-transfer` returns this bundle with a SHA-256 digest.
The grid and the two refit files can also be checked individually.

```sh
umask 077
python3 scripts/replay_eeg.py position "$P/motor" "$P/position-results"
node scripts/check-eeg-replay.mjs position "$P/position-results/position.json"
python3 scripts/replay_eeg.py position-refits "$P/motor" "$P/position-results"
python3 tests/test_run_transfer.py
python3 tests/test_run_refits.py
node --test tests/run-transfer.test.mjs tests/run-refits.test.mjs
```

Uses information from [Schalk G (2009), PhysioNet EEG Motor Movement/Imagery
Dataset v1.0.0](https://doi.org/10.13026/C28G6P), RRID SCR_007345,
[ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).
Credit Schalk et al. (2004), BCI2000, and Pollard et al. (2026), PhysioNet.
