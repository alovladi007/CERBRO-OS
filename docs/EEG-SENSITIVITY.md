# Sensitivity to the distribution of cues and sleep stages

Open **Research laboratories** and choose **Hand-cue sensitivity** or **Sleep-stage sensitivity**. Each comparison uses a single cohort, a fixed evaluation window and the same retained cases for both models. The two selectors compare reference model A with model B. A positive change means B made more correct predictions.

## Motor imagery

The [original transfer study](EEG-TRANSFER-RESULTS.md) gives each participant equal weight. The following exploratory analysis instead pools the trial counts and asks how the result depends on the instructed side. It uses the existing post-cue local classifier as A and post-cue spatial classifier as B.

| Evaluation | Trials | Left correct change | Right correct change | Net correct change | Pooled accuracy change |
| --- | ---: | ---: | ---: | ---: | ---: |
| PhysioNet holdout | 1,918 | +42 | −9 | +33 | +1.72 pp |
| Graz, both days | 2,346 | +52 | +72 | +124 | +5.29 pp |
| Cho, gain corrected | 9,676 | −148 | +529 | +381 | +3.94 pp |

In Cho, the left-hand recall difference is −148/4845 and the right-hand difference is 529/4831. If q is the assumed share of right-hand instructions, the change in pooled accuracy equals (1 − q) times the left difference plus q times the right difference. Under fixed conditional rates the ranking changes at about 21.81% right-hand cues. For PhysioNet the ranking changes in the other direction at about 81.99%. Graz shows a positive difference for both hands.

This is an arithmetic sensitivity calculation. A real change in cue frequency may alter strategies, fatigue or cue-history performance. The original paired intervals cannot be reused for these hypothetical mixes. Visual targets and instructed hands coincide. The comparison cannot establish voluntary control.

## Sleep stages

The [Sleep Cassette study](SLEEP-CASSETTE-RESULTS.md) uses predictions from the same held-out participants for all four input sets. Adding EOG to EEG yields 7,259 additional correct ratings in 408,916 windows. Correct counts change by +2,151 for wake, +1,933 for stage 1, +1,792 for stage 2, −116 for pooled stages 3 and 4, and +1,499 for REM. Restricting evaluation to the existing sleep context changes the wake difference to −617. This subset depends on known sleep boundaries.

For target stage proportions w, the joint proportion in cell (i,j) is w[i] times the observed conditional probability of prediction j given reference i. The viewer recomputes accuracy, precision and F1 from that joint table. The equal-stage scenario makes accuracy equal to the original balanced accuracy. Adjusting wake preserves relative proportions among the other stages. Changing the analysis window changes the original predictions included in the table. Moving the slider keeps those observations fixed.

## What the error tables can establish

Within each reference class let a and b be the correct counts for A and B among n observations. The number both got right is between max(0, a + b − n) and min(a,b). Subtract that number from b for corrections and from a for losses. Summing over classes gives sharp bounds from the supplied marginal counts alone. Corrections and losses reach their minima together and their maxima together. In Cho the possible correction count is 529 to 4,320 and the possible loss count is 148 to 3,939. Net gain is always 381. No paired significance test can be reconstructed from these counts alone. Repeated observations within people are dependent.

## Reproduction

Open `/app/#research-labs/cue-sensitivity` or `/app/#research-labs/sleep-sensitivity`. Export analysis saves both matrices, reference metadata, scenario proportions and numeric results to JSON locally. Precision is null for a class without predictions. Only the observed tables enter the error bounds.

Run `node --test tests/paired-errors.test.mjs tests/eeg-sensitivity.test.mjs`. Tests enumerate all feasible correctness overlaps through 12 observations per class, check all displayed model pairs and recover all eight original sleep accuracy and macro F1 estimates to within 1e-12. No recordings, new model fits or individual predictions enter this analysis.

## Smallest change in class shares that ties accuracy

The final panel in both tools starts with the observed proportions and allows
all classes to vary simultaneously. This differs from changing wake alone or
selecting five equal stages. It concerns pooled accuracy only. The original
participant-weighted motor outcome and macro F1 use different objectives.

| Comparison | Minimum share moved | One possible tie |
| --- | ---: | --- |
| Cho, spatial vs local | 28.12% | 21.81% right cues |
| PhysioNet, spatial vs local | 32.61% | 81.99% right cues |
| Graz both days, spatial vs local | Infeasible | Spatial recall is higher on both sides |
| Full sleep recordings, combined vs EEG | 43.18% | 53.63% wake and 46.37% pooled stages 3 and 4 |
| Sleep context, combined vs EEG | 33.17% | 66.61% wake, 26.68% stage 2 and 6.71% pooled stages 3 and 4 |

For observed proportions p and a proposed alternative q, the share moved
is half the sum of absolute differences between corresponding proportions.
This total variation distance counts a transfer only once. Give each class
a margin equal to the leading model's recall minus the other model's recall.
The pooled lead is the weighted sum of these margins. A unit of probability
transferred between classes removes at most the difference between the
highest available margin and the lowest one. Sending mass from the highest
remaining margin to a lowest one attains that bound at every step. Stop at
a zero lead. If even the lowest margin is positive, a tie is impossible.
If it is zero, a tie is possible but a reversal is impossible.

These calculations allow zero proportions and keep conditional error rates
fixed. The nearest full-recording tie drops three stages entirely. It is an
extreme hypothetical distribution. It does not estimate a likely change
between nights or establish a physiological effect. The exported JSON field
`observedAccuracyTie` includes the distance, a feasible mix in the same order
as the original matrix rows and whether the ranking can reverse.

Run `python scripts/verify_eeg_ties.py` with Node, SciPy and NumPy installed.
An independent linear program minimizes half the sum of absolute changes
subject to nonnegative proportions summing to one and identical accuracies.
It verified the reported optima or infeasibility for 202 ordered comparisons,
including reverse order. Of these, 80 allow a tie. Reversing model order
does not supply independent evidence.

## Same-trial comparison

The hand-cue view now links [direct pairs and tighter ranges](CUE-OVERLAP-RESULTS.md)
where the original cohort and both classifiers match. Exported `overlap.kind`
distinguishes `measured`, `conditional-bounds` and `margins`. The original
`comparison` object always retains the separate-matrix bounds.
