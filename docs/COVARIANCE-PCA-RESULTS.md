# A matched EEG feature comparison

Open **Research laboratories → Compare motor tasks → Do the strongest
patterns distinguish the cues?** The comparison is fixed to left and
right fist imagery. Changing the movement study above it leaves this
cohort unchanged.

## Findings

With 12 features in both models, supervised spatial filtering gave
59.00% balanced accuracy after the cue. Principal component analysis
(PCA) on log covariance matrices gave 53.74%. The paired change
was −5.26 percentage points across 43 held-out people. Fourteen
people scored higher with PCA and 29 scored lower. Both models
used cue labels for their final ridge classifier. Only the PCA
feature extraction step was independent of training labels.

| Second model minus first | Mean change, points | Paired 95% interval |
| --- | ---: | ---: |
| PCA minus spatial after cue | −5.26 | −8.86 to −1.43 |
| PCA minus spatial before cue | −1.90 | −4.56 to +0.62 |
| After minus before, spatial | +5.23 | +1.71 to +8.94 |
| After minus before, PCA | +1.88 | −0.43 to +4.22 |

Post-cue PCA improved pooled left-cue recall by 43 correct answers
out of 971 but lost 140 correct answers out of 947 right cues. The
headline figure weights people equally. The intervals use 10,000
participant resamples with the training sample fixed. This exploratory
study reuses an existing holdout. Visual cues, cue order and movement
may affect performance. It cannot establish device control.

## Geometry and verification

The [plan](COVARIANCE-PCA-PROTOCOL.md) predated scoring. Both original
spatial confusion matrices and participant means matched the published
[within-mode analysis](CROSS-TASK-RESULTS.md). All 327 source recordings
are included in screening. There were 2,692 training trials from 60
people and 1,918 test trials from 43 others.

Within each band the four leading principal components retained 29.13%,
31.91% and 37.93% of post-cue training variance, respectively, in
8–13, 13–20 and 20–30 Hz. The largest absolute entrywise discrepancy
between the projection matrices obtained by singular value decomposition
and eigendecomposition was below 7 × 10⁻¹⁵ across both windows.
The percentages describe reconstruction of the training measurements.
They do not quantify cue information.

## Reproduce and compare

Use the [private cache setup](CROSS-TASK-RESULTS.md#recovery-after-interrupted-acquisition).
Only the 327 unilateral imagery reductions and release index are needed.
The app supports local comparison of the resulting JSON under **Methods
and reproducibility**. The preview builder needs only the checked-in
web sources and Python standard library. Choose a new output filename.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python scripts/motor_resume.py "$P/cache" --imagery-only
python scripts/covariance_pca.py "$P/cache" > "$P/pca.json"
python tests/test_covariance_pca.py
node --test tests/cross-task.test.mjs
python scripts/eeg_preview.py cross-task "$P/movement.html"
python scripts/eeg_preview.py graz-b "$P/calibration.html"
python tests/cross-task-browser.py "$P/movement.html"
python tests/graz-b-browser.py "$P/calibration.html"
```

The browser tests use Playwright with Chromium. No source recordings,
participant features or individual predictions are embedded in these
previews. Data from Schalk G (2009), [EEG Motor Movement/Imagery
Dataset v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, ODC-By
1.0. Credit Schalk et al. (2004), BCI2000, and Pollard et al. (2026),
PhysioNet.
