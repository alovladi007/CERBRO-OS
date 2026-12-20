# Which motor imagery predictions changed?

This exploratory analysis follows the [original study](MOTOR-IMAGERY-PROTOCOL.md)
and [transition analysis](MOTOR-IMAGERY-CONTROLS.md). It uses the same
participants and instructions. It leaves the original primary outcome and
its inference unchanged.

## What the published transitions identify

A simple rule predicts the opposite of the preceding instruction. It is
correct on switches and wrong on repeats by definition. This rule has no fitted
parameters. The fitted cue-history decoder also uses the ordinal position of
the current cue and can make a prediction at the start of a run.

Of 1,918 retained test cues, 1,791 had a preceding instruction. Of those,
1,366 were switches and 425 were repeats. The other 127 cues have no preceding
instruction and are excluded here. A rejected signal window does not erase
the previous instruction. The published counts of correct EEG predictions
by transition therefore identify the following joint outcomes exactly.

| Rule compared with | Both right | EEG only right | Rule only right | Both wrong | Pooled EEG accuracy |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pre-cue EEG | 773 | 187 | 593 | 238 | 53.60% |
| Post-cue EEG | 786 | 235 | 580 | 190 | 57.01% |

The rule correctly classifies 76.27% of these 1,791 cues. Post-cue EEG
corrects 235 mistakes on repeats but loses 580 correct classifications on
switches. The corresponding net change is −345. This is a descriptive check
of the cue schedule. It cannot establish voluntary control. The comparison
pools trials, so it uses different weights from the original participant-mean
balanced accuracy. No independent-trial significance test is appropriate.

## Measured same-trial outcomes

Two independent implementations replayed all 327 original EDFs and the
pinned release index. They agreed on all 24 hand-specific joint cells and
the six transition counts. Both used the frozen screening rules and the
same 43 evaluation participants. Independent calculation on the same
recordings checks reproducibility. It provides no new cohort.

| Baseline → comparison | Trials | Both right | Corrected | Lost | Both wrong | Net correct |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Pre-cue → post-cue EEG | 1,918 | 779 | 322 | 260 | 557 | +62 |
| Fitted cue history → post-cue EEG | 1,918 | 825 | 276 | 600 | 217 | −324 |
| General → personal EEG on run 12 | 641 | 252 | 129 | 108 | 152 | +21 |

The +62 pooled gain combines seven fewer correct left cues with 69 more
correct right cues. Personalization had the opposite imbalance, with 36
more left and 15 fewer right cues correct. The primary study gives each
person equal weight and balances the two sides within person.

## Bounds available before replay

Take the first method as baseline. A correction means the first method was
wrong and the second right. A loss means the reverse. The marginal confusion
tables by instructed side alone allow the following ranges.

| Baseline → comparison | Trials | Corrections | Losses | Net correct |
| --- | ---: | ---: | ---: | ---: |
| Pre-cue → post-cue EEG | 1,918 | 69–879 | 7–817 | +62 |
| Fitted cue history → post-cue EEG | 1,918 | 0–493 | 324–817 | −324 |
| General → personal EEG on run 12 | 641 | 36–281 | 15–260 | +21 |

These are [bounds from side-specific counts](EEG-SENSITIVITY.md). Other
information can narrow them. For example the repeat, switch and initial cue
strata separately require at least 0, 193 and 32 trials where both EEG
windows are correct. Together these imply at least 225 such trials, three
more than the minimum from hand-specific counts alone. The local worker
checks both constraints.

## Local replication

In **Research laboratories → Left or right fist?**, choose the 327 recordings
for runs 04, 08 and 12 and the pinned release index. The worker
verifies the digests, screens the data and compares predictions on each
individual trial in memory. Both original and personal models predict the
same run 12 rows. The personal fit uses only runs 04 and 08. Before returning
counts the worker requires all five original confusion matrices, participant
summaries, spectral results, screening and transition counts to match.
It returns aggregate counts by model pair and instructed hand only. These
checks detect drift. Matching margins alone cannot authenticate joint counts.

For a second calculation use the local analysis dependencies in
[requirements-transfer.txt](../scripts/requirements-transfer.txt) with a
private directory outside the source tree. Keep the browser export there.
Alternatively run the same JavaScript worker calculations in Node 24
with a flat directory readable only by its owner.
The Python reader supports the original EDFs and the verified lossless
[packed recording format](EVIDENCE-AUDIT.md).

```sh
umask 077
node scripts/replay_imagery.mjs "$P/phys" > "$P/CERBRO-Imagery-Pairs.json"
OPENBLAS_NUM_THREADS=1 python scripts/imagery_overlap.py "$P/phys" \
  --compare "$P/CERBRO-Imagery-Pairs.json" > "$P/checked-pairs.json"
```

Omit `--compare` to produce an independent aggregate without a browser export.
The script uses the frozen Python feature extractor and solves ridge with
augmented least squares. It counts correctness combinations by vectorized
histograms. It requires agreement with the published model summaries and,
when supplied, the entire browser pair export. Neither implementation emits
participant rows, individual predictions, filenames, weights or waveforms.

The cross-language tests compare independently computed results on three
generated cohorts with 20, 23 and 43 test groups. These checks run without EDFs. The measured table above was
obtained separately by running both commands on the pinned release.

```sh
node --test tests/motor-imagery.test.mjs tests/imagery-overlap.test.mjs
python -m unittest discover -s tests -p 'test_imagery_overlap.py'
```

Uses information from Schalk G (2009), [EEG Motor Movement/Imagery Dataset
1.0.0, PhysioNet](https://doi.org/10.13026/C28G6P), under
[ODC Attribution 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).


## Release folder selection

The folder picker is optional on supporting browsers. Selecting a directory
enumerates names on the device and passes only the required filenames to the
study worker. Select a single release with its original SHA256SUMS.txt. The
resting study selects 218 EDFs for runs 01 and 02. The imagery study selects
327 recordings for runs 04, 08 and 12. Unrelated runs are ignored in folder
mode. Repeated relevant filenames and partial sets are rejected. The
individual file chooser remains available for prepared flat directories.

For imagery only, a local .edf.z recording in the format described in the
[offline audit](EVIDENCE-AUDIT.md) can substitute for a missing original.
A browser with DecompressionStream expands the zlib-compressed differences
in memory. Both compressed and restored sizes are limited to 5,000,000 bytes
per file, and the reconstructed EDF must match the original file digest.
An original always takes priority over a packed alternative. An invalid
original stops the analysis. No unpacked files are written. Clearing the
selection invalidates the current result and releases the selected files.

Tests exercise a Python-produced wraparound example, 75,000 generated
words, truncated data, expansion limits, duplicate names and clearing the
selection. Run `node --test tests/eeg-release-files.test.mjs`.


## Plan for participant uncertainty

After inspecting pooled counts, specify the following exploratory analysis
before computing intervals. Retain all three fitted comparisons, including
the run 12 restriction. Report pooled corrections per original error,
losses per originally correct prediction, changed predictions per trial
and net accuracy change. Use the same 10,000 paired resamples of 43 people
with replacement across comparisons, keeping each person's trials, run
order and calibration together. Sum counts within each resample before
division. Use linear percentile endpoints at 2.5% and 97.5%. Fail if a
denominator vanishes. Seed a 32-bit xorshift stream with 20261220, reject
the incomplete high tail before taking indices modulo 43. Verify against
a separate implementation. These exploratory intervals condition on
the fitted models. They omit training variation and multiplicity adjustment.
Do not use a test assuming trials are independent or release person rows.

## Participant uncertainty results

The [analysis plan](https://github.com/alovladi007/CERBRO-OS/commit/07bde3a46795d6b6b9414218af5eea461b5e855b)
preceded these resamples. The point estimates pool screened instructions.
The intervals keep people together. Each column uses a different denominator
as shown in the heading. Brackets give the 95% percentile interval.

| Comparison | Corrected / original errors | Lost / original correct | Changed / all | Net accuracy change, points |
| --- | ---: | ---: | ---: | ---: |
| Before → after | 36.63% [29.97, 43.50] | 25.02% [20.36, 29.73] | 30.34% [25.55, 35.06] | +3.23 [−0.05, +6.58] |
| History → after | 55.98% [51.58, 60.40] | 42.11% [38.78, 45.30] | 45.67% [43.53, 47.84] | −16.89 [−20.22, −13.46] |
| General → personal | 45.91% [38.38, 53.41] | 30.00% [23.61, 36.83] | 36.97% [31.06, 42.86] | +3.28 [−0.78, +7.34] |

For instance, 276 corrections among 493 history errors is a larger percentage
than 600 losses among 1,425 originally correct cues. The net uses the same
denominator for both counts, giving 324 fewer correct on 1,918 trials.
The timing and personalization intervals both include zero. The pooled
rate change answers a different question from the primary balanced score.

Both implementations used xorshift32 with shifts 13, 17 and 5. Subtract
one from each nonzero output and reject values at or above the largest
multiple of 43 no greater than 2³²−1. The browser sums drawn vectors.
NumPy multiplies a participant multiplicity matrix by grouped counts.
The original-release runs agreed on 12 estimates and 24 interval endpoints
within 1e−12. The same two commands also compare the paired counts.

```sh
umask 077
node scripts/replay_imagery.mjs "$P/phys" --uncertainty > "$P/intervals.json"
OPENBLAS_NUM_THREADS=1 python scripts/imagery_uncertainty.py "$P/phys" \
  --compare "$P/intervals.json" > "$P/verified-intervals.json"
node --test tests/imagery-uncertainty.test.mjs
python -m unittest discover -s tests -p 'test_imagery_uncertainty.py'
```

The offline view shows the net interval for each fitted comparison. Expand
the participant resampling table for conditional rates or the separate
bounds table to inspect what hand margins alone could establish. Selecting
a new local release invalidates the earlier export. The browser worker
checks the paired counts and all uncertainty results before permitting a
local aggregate export.
