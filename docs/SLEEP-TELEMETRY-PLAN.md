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
