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

## Reproduction

The plan above is recorded in commit `0a72dc50f934ef94da5ae0a6e7271a8be5c026d3`.
From the project root, use the pinned [sleep dependencies](SLEEP-CASSETTE-PROTOCOL.md),
a private directory and a complete trusted cache.

```sh
umask 077
OPENBLAS_NUM_THREADS=1 python scripts/sleep_overlap.py "$P/sleep" > "$P/sleep-pairs.json"
python -m unittest discover -s tests -p 'test_sleep*.py'
```

The script writes JSON only after a full successful replay. Within each
person and stage it counts 16 patterns of agreement with the reference
label across the four methods. Reducing those counts to four cells for
a pair preserves the pairing. Neither the internal patterns nor the
person-level rows are exported. The reported proportions use 0 to 1 for
rates and −1 to 1 for changes. Stage order is wake, 1, 2, pooled 3 and 4,
then REM. Each contrast key lists the second method first, as in
`combined-eeg` for combined minus EEG.

The software checks cover a generated 153-night, 78-group cache, all 16
patterns and independently indexed whole-person resampling. Changing a
prediction and recomputing its local checksum still caused rejection when
the published confusion matrix changed. Those checks do not rule out a
replacement that preserves every checked summary. The initial check lacked the original prediction cache.
The [completed forest replay](SLEEP-FOREST-PAIRS.md) subsequently recovered
all 20 fits and verified the actual joint counts and intervals.

## Browser inspection

Open **Research laboratories → Sleep-stage sensitivity**. The wake table
uses the published matrices. It explains the selected models across both
windows regardless of the hypothetical mixture below it. For combined versus
EEG alone, the observed net gain inside context is 4,491 across all stages.
Outside context the gain is 2,768. Together they give 7,259. The minimum
number of corrections increases from 7,375 to 7,992 when splitting wake by
context. The minimum loss count increases from 116 to 733. These values are
lower bounds from the disjoint counts, not measured pairs.

The optional report field accepts the JSON produced by the script, up to
48 KiB. The inspector checks the protocol and feature pins, every stage
margin, all pooled change values and the identity of full counts with
context plus outside counts in each of the four cells. It displays the
selected scope and comparison in memory. Clearing the file or leaving the
view removes the result. File information is excluded from scenario exports.
Matching a table does not authenticate its origin, equal-person estimate
or bootstrap limits. Verify those on the original local cache.

## Independent paired calculation

With a complete, trusted feature and prediction directory, run both checks
before releasing a result.

```sh
umask 077
OPENBLAS_NUM_THREADS=1 python scripts/verify_sleep_overlap.py "$P/sleep" > "$P/verified-sleep-pairs.json"
```

The first path streams the nights, validates the historical metrics and
counts the four-method correctness patterns. The second path reads the
feature cache through the original study loader, checks the ordered digest,
assigns the out-of-fold predictions by Boolean masks, and counts each pair
directly. It selects the outside windows explicitly. Its bootstrap indexes
all draws of people directly, keeping their nights together. The two paths
must agree on every field across three scopes and three comparisons. Counts
must match exactly, and interval endpoints and point estimates must agree
within 1e−12. Both use the same files and published split. This check does
not establish independent training or external validity.

A generated 153-night test covers the entire comparison, including rejection
of a changed interval or an extra field. Separately, on two original matched
recordings and annotations from the release, the MNE reader agreed on signals
and labels for 5,454 epochs. JavaScript and SciPy agreed on 720 spectral
features from 20 windows. Those reader checks do not measure paired model
accuracy. No recordings, annotations or per-person statistics are bundled.

## Bounded recovery

Use an existing operator-only directory outside the source tree. Use only
one writer. The helper takes a local directory lock. Earlier commands do
not take that lock, so stop them first. With an index present the default
command inventories local files and does no downloading or training.

```sh
umask 077
mkdir -p "$P/sleep"
export OPENBLAS_NUM_THREADS=1
python scripts/sleep_continue.py "$P/sleep" --nights 153 --workers 2 --seconds 900
python scripts/sleep_continue.py "$P/sleep" --batches 60 --seconds 900
python scripts/sleep_continue.py "$P/sleep"
```

A positive night budget permits indexed public downloads. It limits new
night pairs. The pinned processor discards the original recordings after
feature extraction. One or two workers may acquire separate nights.
A partial count reports cache files present. Only the complete ordered
digest can verify the 408,916 retained feature rows. Training requires
that digest, the pinned source files and the original numerical versions.

Each batch adds five trees to one of the 20 original classifiers. Both
the training and acquisition budgets default to zero. The full study
requires 600 batches. A deadline prevents starting another night or
another training batch after a saved boundary. Allow time for in-flight
downloads, a final batch and verification. Partial numeric accumulators
remain private and are checked by the original recovery code on resume.

A JSON inventory with status 1 means the prediction set is incomplete.
Status 0 means all 20 prediction files passed cache checks. Neither is
a performance result. Run the independent paired verifier above to check
the historical summaries and joint outcomes. A failure without JSON
requires investigation of the release, cache or environment.

### Local recovery on a limited host

The default runner fits one tree at a time. With adequate memory, use
`python scripts/sleep_continue.py "$P/sleep" --tree-workers 5 --batches 600`.
The optional thread count ranges from one to five. Only trees within a
batch fit concurrently. The random seed stream, 150 trees per fit,
summation order and final argmax stay fixed. The separate `--workers`
option controls acquisition only. The optional `--reverse` visits the
same 20 fits from the other end, useful when recovering later folds.
Use one writer per private directory. Feature verification always comes
before fitting, including after an interruption.

A generated-array regression checks all five probabilities for each
held example against the original serial forest after a serial first
batch and a parallel restart. Completing any subset of these fits is
insufficient for an overlap report. Run the full independent check before
using aggregate results.
