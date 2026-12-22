# Does balancing cue history help across movement and imagery?

**No consistent improvement emerged.** In the primary comparison, models
trained on movement decoded fists versus feet imagery with 58.34% balanced
accuracy under ordinary training and 58.65% after balancing. The difference
was +0.31 percentage points. Its paired 95% interval ranged from −2.47 to
+2.03 points when training and test people were both resampled. Balancing
scored higher in 439 of 1,000 refits. That frequency describes these
resamples and is not a probability that the method works.

Open **Research laboratories → Compare motor tasks**. Choose the instructions
and test mode at the top. Under **Does balancing help across movement and
imagery?**, select the training mode or compare the two changes. This panel
always uses all runs. The run selector in the earlier panel affects only
the separate same-mode sensitivity analysis.

## When training and test modes differ

All differences and intervals are in percentage points. Each person
contributes the mean of their two instruction recalls, including first
cues. The table compares two training strategies on identical test trials.
The test-only column keeps the fitted models fixed.

| Instructions | Train → test | People | Trials | Ordinary | Balanced | Change | 95% test only | 95% with refits |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fists / feet | Movement → imagery | 41 | 1,833 | 58.34% | 58.65% | +0.31 | −0.94 to +1.50 | −2.47 to +2.03 |
| Fists / feet | Imagery → movement | 41 | 1,823 | 62.24% | 62.63% | +0.39 | −0.47 to +1.24 | −2.53 to +2.58 |
| Left / right | Movement → imagery | 43 | 1,918 | 58.37% | 58.41% | +0.04 | −1.14 to +1.21 | −2.65 to +1.72 |
| Left / right | Imagery → movement | 43 | 1,920 | 59.36% | 56.94% | −2.42 | −4.04 to −0.88 | −3.00 to +1.61 |

The largest observed decline illustrates the importance of training
uncertainty. For left/right movement, the balanced imagery fit corrected
73 decisions and lost 120. The interval excluded zero when only test
people varied. Relearning the filters and classifier each time made the
direction uncertain. The pooled trial counts and person-weighted scores
have different denominators.

## Does the effect of balancing depend on training mode?

For each test mode, subtract the same-mode change from the other-mode
change **within each draw**. A positive result means balancing was more
favorable across modes. It can occur when both strategies lose accuracy.
Intervals below all resample training and test participants.

| Test | Same-mode change | Same-mode 95% | Difference of changes | Difference 95% |
| --- | ---: | ---: | ---: | ---: |
| Fists / feet imagery | −0.66 | −2.94 to +1.96 | +0.98 | −2.87 to +3.66 |
| Fists / feet movement | +0.11 | −2.43 to +1.95 | +0.28 | −3.13 to +3.53 |
| Left / right imagery | −0.53 | −2.57 to +1.83 | +0.57 | −3.09 to +2.92 |
| Left / right movement | −0.12 | −3.21 to +1.45 | −2.30 | −3.06 to +3.38 |

Differences use unrounded values. The [protocol](HISTORY-TRANSFER-PROTOCOL.md)
was frozen after the original transfer and same-mode results were known.
The study reuses 7,494 held-out trials. People overlap across rows. No
multiple-comparison adjustment or equivalence test was performed. Visual
cue processing, eye movements and muscle activity can contribute to
decoding. These results do not establish voluntary motor control.

## Reproduce and check

Use the [verified private cache and scientific environment](CROSS-TASK-RESULTS.md).
Only the 1,308 task recordings contribute to the fits. The complete
release includes 218 additional baseline recordings. Keep every person's
runs together in either training or testing. The 60 training people are
resampled separately from the held-out group. Each of the 2,000 draws
across the two instruction pairs trains four models, two strategies in
each of two modes, for 8,000 refits in total. Both test modes use those
same refits. First-cue mass stays at one. The other weights are recalculated
on every resampled training set. The model receives only post-cue EEG at
prediction time.

The original unweighted transfer bootstrap uses participant sums. This
implementation instead duplicates trials of resampled people. It reproduces
the original interval bounds and sign counts in all four directions. The
full-sample models also matched an independent Cholesky and augmented
least-squares calculation. Both methods share the same inputs.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python3 scripts/replay_eeg.py refits "$P/cache" "$P/refit-results"
python3 scripts/replay_eeg.py refits "$P/cache" "$P/refit-results" --status
python3 tests/test_history_transfer.py
node --test tests/history-transfer.test.mjs
```

The [checkpoint runner](EEG-RESTART.md) verifies each of the four reports
before saving it. Choose a new private output directory to rerun all fits.
The two new JSON files are named `balance-unilateral.json` and
`balance-bilateral.json`. Compare either one locally under **Methods and
reproducibility**, or choose **Export paired refits** for the combined
report. The read-only endpoint `/api/v1/eeg/history-transfer` serves the
same aggregate with a SHA-256 digest.

Uses information from [Schalk G (2009), PhysioNet EEG Motor Movement/Imagery
Dataset v1.0.0](https://doi.org/10.13026/C28G6P), RRID SCR_007345,
[ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).
Credit Schalk et al. (2004), BCI2000, and Pollard et al. (2026), PhysioNet.
