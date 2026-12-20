# Does balancing cue history during fitting improve instruction decoding?

Exploratory extension of b5c89b0, frozen before computing weighted results.
Earlier test outcomes and cue imbalance informed this question. These are
held-out people for fitting, but the study is not a new confirmatory sample.
Use only the pinned public EEGMMIDB v1.0.0 release under ODC-By 1.0.
See [source and attribution](CROSS-TASK-RESULTS.md).

## Primary comparison

Use all 327 left/right imagery recordings (runs 4, 8, 12), original
screening and participant split, 60 training and 43 test people. Require
the original five model scores and confusion matrices to replicate before
proceeding. Compare ordinary post-cue spatial EEG to history-balanced
post-cue spatial EEG. Keep first cues in both fits with unit mass. On all
other training trials assign each (current instruction, previous instruction)
cell one quarter of non-first total mass, uniform inside each cell. Use
the original preceding cue even if it failed screening. Abort on an empty
training cell. No cue metadata enters either predictor at inference.

Apply the masses to class covariance means before existing shrinkage and
spatial filtering, then to centering, population variance and ridge loss.
Keep the unpenalized intercept, penalty 10, bands, windows and component
count unchanged. Check unit weights against the original predictions and
check the weighted fit by an independent numerical formulation.

Primary outcome is weighted minus ordinary balanced accuracy in percentage
points, averaging both instruction recalls per person then averaging people,
including first cues. Report a paired percentile interval (2.5%, 97.5%)
from 10,000 test-person bootstrap draws, NumPy default_rng seed 61220.
Also show pooled recall by transition and class, equal-cell recall over the
four non-first cells, and the effective training size (sum of masses squared
divided by sum of squared masses). Effective size describes weight dispersion
only. No significance testing or parameter selection.

## Run sensitivity

Repeat the comparison three times. Omit one run number across all training
people and score only that run in all test people. Relearn masses and all
model parameters each time. Keep the original eligible cohort and use the
same participant draws. These estimates share people and training runs.
Differences can reflect training size, run order or trial composition.

## Extension when the full cache verifies

Repeat the same within-mode experiment for the other three tasks using
the paired cohorts from the main study. Require the full main report to
match before this extension. Use seeds 61221 for unilateral movement,
61222 for bilateral imagery and 61223 for bilateral movement. Require
ordinary all-run scores and confusion counts to match published within-mode
results. No comparisons across unmatched participant groups. All intervals
condition on training. Keep participant records, fitted parameters,
recordings and predictions private. Publish only aggregates.
