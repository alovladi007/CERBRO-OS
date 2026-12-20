# Sleep Cassette paired errors

This exploratory plan is written after inspection of the published full
and sleep-context confusion matrices. It precedes any new analysis of joint
prediction records. It leaves the [original study](SLEEP-CASSETTE-PROTOCOL.md)
and all its model and feature definitions unchanged.

## What can be determined now

The context selected the interval from 30 minutes before the first annotated
sleep to 30 minutes after the last annotated sleep, after applying the study
screening rules. Both analyses use the same predictions for overlapping
30-second epochs. For each model subtract the context matrix from the full
matrix. Require nonnegative cells, equal reference totals across models,
and wake as the only reference label in the complement. This subtraction
does not require participant rows or model predictions.

The combined model gained 2,768 correct wake ratings over EEG alone in the
214,542 windows outside context. It lost 617 in the 65,005 wake windows
inside context. All four sleep labels lie inside the reference-dependent
context. The two sets are disjoint. This allows tighter bounds on possible
corrections and losses than a single wake row. No independent clinical
assessment, patient-level result or causal claim follows from these counts.

## Planned replay with private caches

Use only the verified feature inventory and all 20 fold prediction files
from the original five participant-separated folds. Require the previously
published confusion counts, model summaries, fold sizes, feature hash and
bootstrap results to match first. A local checksum cannot authenticate a
deliberately substituted prediction file. Keep the original provenance.

Use the same epoch index for each method. Compute both right, second only
right (correction), first only right (loss), and both wrong within each
reference stage. The lead comparison is EEG → EEG plus EOG. Also report
EOG → EEG and recording progress → EEG as secondary checks. Retain the
three scopes of full recordings, reference-dependent sleep context and
the wake-only complement. Never treat overlapping scopes as independent.

For each scope and contrast estimate corrections, losses and net change
as proportions of all retained windows. Estimate mean within-person net
change separately so that long recordings have no more weight. Keep the
two nights of a person together. For a scope with missing participants,
use only participants with at least one retained window and report that
denominator. For 10,000 percentile draws with NumPy default generator seed
818, draw whole participants with replacement and reuse the draw for both
methods. For pooled rates, divide resampled total counts by the resampled
number of windows. For equal-person change, average within-person net
proportions. Report 2.5th and 97.5th percentiles. Intervals are conditional
on the existing fits and sampled people. They do not include retraining
uncertainty. Do not test independent windows for significance.

Never export prediction sequences, subject identifiers, per-person estimates,
file paths, fitted models or feature arrays. Generated test data are solely
for software validation. An absent cache cannot produce measured counts.

Uses information from Kemp (2013), [Sleep-EDF Expanded 1.0.0, PhysioNet](https://doi.org/10.13026/C2X676), ODC Attribution 1.0.
