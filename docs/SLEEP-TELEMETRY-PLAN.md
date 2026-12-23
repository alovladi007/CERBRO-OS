# Sleep stage transfer to the Sleep Telemetry study

Freeze this secondary analysis before extracting the target outcomes.
The [Sleep Cassette linear results](SLEEP-LINEAR-RESULTS.md) are known.
Use the independently collected hospital study in [Sleep-EDF Expanded
1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), Kemp (2013),
PhysioNet, DOI 10.13026/C2X676, ODC Attribution 1.0. Its two nights
include placebo and temazepam. Pool them within each of 22 people. No
treatment inference. The two studies have different identifiers and
recording protocols. Person identity across studies cannot be proven
from study prefixes alone. Screen for duplicate file digests.

Use all 153 Cassette nights (78 people) for fitting only. Use all
44 Telemetry nights exclusively for evaluation. Require the original
index digest and source feature digest, every target recording and
annotation digest, the same three calibrated channels, clocks, sample
rates, 30-second alignment, label mapping, amplitude screen and features.
Require exact file counts and both nights per person. Stop if alignment
or extraction fails. Never select thresholds using target performance.

Refit the fixed class-balanced linear classifiers on all development
folds. Keep the 0.01 penalty and training standardization. Require QR
and normal equations to agree on every prediction. The primary contrast
is EEG plus EOG minus EEG, mean within-person accuracy change on full
recordings. Secondary outcomes include pooled accuracy, macro F1, mean
recall, corrections, losses and recall by reference stage, including
stage 1, REM, deep sleep and wake within the original 30-minute context.
Include EOG alone and recording progress as controls. Report both
full and context scopes. Count joint correctness by direct comparisons
and check against the confusion matrices. Resample whole people with
both nights, 10,000 paired percentile draws at seed 818. Verify direct
indexing and multiplicity weights. Intervals condition on the fitted
models and omit multiplicity adjustment. Export only aggregate results.

## Reader clarification before scoring

Inspection of the recording format revealed 10-second EDF records.
The Cassette loader expects 30 or 60 seconds. Group three complete
records per epoch, concatenating samples of the same channel before
moving to the next channel. Preserve the EDF calibration and start
clock. Count trailing 10 or 20 seconds separately and exclude them
from the denominator. Never pad a partial epoch. Tests exercise the
channel boundaries, tail and inconsistent byte counts.

## Reproduction

The first argument is the verified private Cassette cache, including
its original checksum index. Use an empty, separate operator-only
directory for the second argument. The download command checks and
retains private raw files locally. It never starts analysis. Repeating
it can resume a missing file. The second command runs offline and
reverifies the inputs. Do not transfer the raw directory to Git or Sites.

```sh
umask 077
mkdir -p "$P/telemetry"
python scripts/sleep_telemetry.py "$P/sleep" "$P/telemetry" --fetch 44
python scripts/sleep_telemetry.py "$P/sleep" "$P/telemetry" > "$P/telemetry-summary.json"
```

Before scoring, run the second EDF reader with MNE installed.

```sh
python scripts/verify_telemetry.py "$P/sleep" "$P/telemetry"
```

This checks every original electrode sample in each complete epoch
against the regrouped and calibrated signal to an absolute tolerance of
one billionth of a microvolt. It separately reads annotation onsets,
durations and stages and requires exact agreement on the epoch grid.
Temporary copies remain under the private target directory. Confirm
that 44 nights account for 45,446 complete epochs and 430 trailing
seconds before any stage or amplitude exclusions.

## Results after the protocol freeze

Two offline runs produced byte-identical summaries. The 153 training
nights reproduced the locked digest for 408,916 Cassette epochs.
Of 45,446 complete Telemetry epochs, 2,672 were unscored, 83 marked
movement and 2,856 outside the amplitude limits. We scored 39,835.

Adding horizontal EOG to EEG changed accuracy by **+1.48 percentage
points** averaged over the 22 people (95% paired bootstrap interval
+0.20 to +2.91). The prespecified context analysis retained 39,741
epochs and gave +1.48 points (+0.20 to +2.93). These intervals
condition on the trained classifiers and the available studies.

| Input | Full pooled accuracy | Macro F1 |
|---|---:|---:|
| EEG | 74.16% | 66.18% |
| EEG plus EOG | 75.78% | 67.45% |
| EOG | 66.11% | 58.52% |
| Recording progress | 24.77% | 14.71% |

The combined model corrected 2,366 EEG errors and lost 1,722 correct
decisions. The net 644 epochs give a pooled change of 1.62 points.
Pooling gives longer recordings more weight. The primary estimate
weights people equally. These historical ratings and pooled treatment
conditions limit generalization. No clinical recommendation follows.
