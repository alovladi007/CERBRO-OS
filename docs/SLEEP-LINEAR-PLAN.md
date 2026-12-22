# Separate linear control for sleep-stage pairing

Freeze this follow-up before fitting it. The previously reported nonlinear
model scores are known. Recovery of all 20 original forests is underway
and their [original replay requirements](SLEEP-OVERLAP.md) stay in force.
This experiment addresses the same question using an independently
specified, inexpensive linear classifier. Its errors can never supply
any missing forest prediction or enter the forest report.

## Data and validation

Require the pinned Sleep Cassette inventory and ordered feature digest,
all 153 nights, all 408,916 retained epochs and the original 78 people
in five participant folds. Keep both nights together. Reserve each
fold in turn and train on all retained epochs in the other folds.
Never use the sleep-context mask for training. Fix the channel groups
to EEG (first 24), EOG (last 12), their concatenation (36), and a
separate one-variable recording-progress control.

Use five one-hot output columns and train an intercept and ridge slopes.
Weight every class equally and every training epoch within class equally,
with weights summing to one. Center and standardize each input using
those training weights, with scale one for deviations below 1e-12.
Minimize weighted squared error plus 0.01 times squared slopes with no
intercept penalty. Choose the first largest score in original stage order.
No tuning, calibration, score thresholding or subject-specific adaptation.
Validate each score and every prediction against an independent solve.
Check all original label margins and fold sizes.

## Primary comparison

Compare combined versus EEG on the same epochs in the full recordings.
Report corrections, losses, both right and both wrong by stage, pooled
accuracy change and equal-person accuracy change. Report mean recall,
accuracy and macro F1 for each classifier. As in the original plan,
resample people with both nights, 10,000 draws, seed 818. Show percentile
intervals conditional on the fitted models. Repeat paired comparisons
within the reference sleep context and outside it. Compare EEG against
EOG and recording progress as secondary checks. Validate paired
counts and intervals using direct participant indexing.

Keep all training and evaluation rows private. Report aggregate tables
only. This within-study analysis evaluates a second classifier family.
It cannot provide independent cohort validation, clinical performance,
or a significance test over correlated epochs.
