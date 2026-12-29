# How accurate are the directional-cue probabilities?

This is a separate exploratory comparison after two historical evaluations. The [training rebuild](EEG-DEVELOPMENT-REBUILD-PLAN.md) was still in progress when this plan was written. Its [original cohort evaluation](EEG-COHORT-REPLAY-PLAN.md) has priority. Do not change any model, selection, split, threshold, window or gate in those studies. Only attempt this analysis after two identical verified development receipts and two identical PhysioNet source receipts. No estimates from partial runs.

## Question and eligible data

The encoder predicts right versus left instructions from two-second EEG windows. Two algorithms can make the same binary choices but assign very different probabilities to them. Does the full after-cue ensemble reduce squared probability error compared with a simple frequency-band classifier trained on the same development people?

Use the original [EEGMMIDB](https://doi.org/10.13026/C28G6P) source, the 60-person development cache (2,692 trials) and all 43 source holdouts (1,918 trials). These people were previously analyzed. Require the digest, training order, complete 100 fits, model validation replays, historical spatial baselines, participant pairing and batch boundaries from the unchanged source scorer. Require the newly recomputed aggregate to reproduce the two source receipts exactly. Keep the trial probabilities in memory only. No external cohorts or new downloads enter the comparison.

## Three probability models

1. Average the after-cue probability of class +1 across the 50 selected models, giving them equal weight.
2. Average the 50 before-cue probabilities in the same way. Use both sets of existing fits without recalibration.
3. Fit a simple logistic model on all development after-cue windows, with no access to evaluation examples in any fit or preprocessing estimate. Use exactly the same ten signals, sampling rate of 160 Hz, 320 samples, normalization and clipping as the encoder input. In binary64, remove the mean of each channel and multiply by the symmetric 320-point Hann window. Sum squared magnitudes of unnormalized real Fourier coefficients for bin centers in [8, 12), [12, 20) and [20, 30) Hz separately. Take natural logarithms after flooring each sum at 10⁻¹². Place the three values from each channel together for 30 predictors. Standardize using the development mean and population standard deviation. Set columns with standard deviation below 10⁻¹² to zero for both sets. Minimize the sum of binary log losses plus 5 times the sum of squared slopes, with an unpenalized intercept and no weighting. Use a Newton optimization and independently solve the score equations. Compare every log feature to direct sine and cosine sums. Require absolute errors in features and probabilities and the maximum fitted gradient component each at most 10⁻⁷.

Keep the original spatial classifier’s hard decisions in the preceding comparison. It did not supply calibrated probabilities. For a neutral reference use 0.5 on every trial.

## Endpoints

Use the binary Brier score, the mean squared error against 0 for left and 1 for right. Average every retained trial within person, then weight people equally. Unlike the earlier balanced accuracy estimates, this weights the classes according to each person's actual mix. Lower scores are better. The neutral score is exactly 0.25.

The primary contrast is band classifier minus after-cue ensemble Brier score. Secondary contrasts are before-cue minus after-cue and neutral minus after-cue. Positive differences favor the after-cue encoder. For model scores and all three differences give 95% linear percentile intervals from 10,000 draws of 43 people with replacement, NumPy default_rng seed 742, same draws for all contrasts. Independently check the summaries and bootstrap by alternative summation and resampling multiplicities to absolute tolerance 10⁻¹². Report the count of people with lower, tied (within 10⁻¹²) and higher after-cue loss. Treat any interval containing zero as inconclusive. Intervals condition on fitted models and selected trials. They omit retraining variability and multiplicity.

As descriptive reliability checks, group probabilities into ten equal-width bins, lower endpoint included, upper endpoint excluded except 1 in the final bin. For each give trial count, share of total participant weight, weighted mean probability and weighted observed fraction of right cues. Preserve empty bins with undefined means. Do not select bins after inspection, adjust the models or infer clinical calibration.

## Ensemble size

For each window, form ten five-fold averages by taking the same start index across all five folds. For k = 1, 2, 5 and 10 consider a uniformly chosen subset of k of these averages without replacement. Report the expected Brier score, averaging over people as above. For a trial this equals the all-start squared error plus the population variance of the ten probabilities times (10 − k)/(9k). Verify by explicitly evaluating every subset at all four sizes for every trial to 10⁻¹². This is a comparison of the frozen fits. It does not establish how much actual deployment time or training cost could be saved.

## Publication

Freeze the implementation before the first probability run. Require two fresh offline processes on one CPU each, identical aggregate bytes, a complete source replay in each and all numerical checks above. On any inconsistency preserve the failure record and withhold results. Publish only group aggregates, provenance, compute requirements and limitations. No raw waveforms, trial labels, per-person values, model weights or ranks. Reusing historical data cannot establish new-site transfer, voluntary control, clinical safety or suitability for controlling a device.
