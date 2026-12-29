# Donor information improves the one-run personal imagery baseline

Adding a donor classifier to a one-run personal classifier raised mean balanced accuracy from **56.32% to 61.09%** on a later recording. The paired change was **+4.78 percentage points** (95% bootstrap interval +1.58 to +8.10). On the same 600 cues, **donor-only accuracy was 61.50%**. Adding personal calibration to that donor model gave an uncertain change of −0.40 points (−4.31 to +3.62). These results support use of a donor-only comparator whenever evaluating whether personal calibration adds value.

The [analysis plan](IMAGERY-CALIBRATION-PLAN.md) was frozen at `157767f0ba8fe38268f08cc6ac0e2bd8564a753d` before scoring. This study used only the previously studied EEGMMIDB development split. No original holdout files were opened.

## Common later-run evaluation

The primary one-run blend helped 21 people, tied for eight and hurt 11 compared with their own one-run classifiers. It corrected 32 left and 34 right errors while losing 17 previously correct left and 21 right decisions. Repeating the primary comparison after omitting each of the 20 donors in turn gave improvements ranging from 2.77 to 5.36 points. This check concerns individual donor influence.

| Post-cue model | Personal runs | Mean balanced accuracy (95% interval) | Correct left of 300 | Correct right of 300 |
| --- | --- | ---: | ---: | ---: |
| Donor only | None | 61.50% (57.10 to 65.85) | 176 | 193 |
| Personal only | 04 | 56.32% (52.10 to 60.85) | 158 | 180 |
| Equal blend | 04 | 61.09% (56.65 to 65.54) | 173 | 193 |
| Personal only | 04 and 08 | 58.26% (53.66 to 63.13) | 159 | 189 |
| Equal blend | 04 and 08 | 61.52% (56.47 to 66.63) | 167 | 201 |

| First method minus second | Paired change in points (95% interval) | Better / tied / worse | Corrected / lost |
| --- | ---: | ---: | ---: |
| One-run blend minus one-run personal | **+4.78 (+1.58 to +8.10)** | 21 / 8 / 11 | 66 / 38 |
| One-run blend minus donor | −0.40 (−4.31 to +3.62) | 17 / 5 / 18 | 79 / 82 |
| One-run personal minus donor | −5.18 (−9.42 to −0.56) | 12 / 2 / 26 | 117 / 148 |
| Two-run blend minus two-run personal | +3.26 (+0.07 to +6.27) | 20 / 7 / 13 | 49 / 29 |
| Two-run blend minus donor | +0.02 (−4.38 to +4.42) | 19 / 5 / 16 | 89 / 90 |
| Two-run personal minus donor | −3.24 (−8.44 to +2.21) | 16 / 1 / 23 | 118 / 139 |
| Two-run minus one-run blend | +0.42 (−3.84 to +4.87) | 19 / 4 / 17 | 75 / 73 |
| Two-run minus one-run personal | +1.94 (−2.46 to +6.50) | 21 / 4 / 15 | 94 / 84 |
| One-run blend minus two-run personal | +2.83 (−2.39 to +7.88) | 21 / 3 / 16 | 105 / 87 |

The second personal recording added 599 retained cues across the target group. Both estimates of the change from adding that recording span positive and negative differences. These comparisons establish neither equivalence nor an optimal calibration budget. Differences use unrounded per-person scores. Intervals have no multiplicity adjustment.

## Diagnostic controls

| One-run comparison | Donor only | Personal only | Equal blend |
| --- | ---: | ---: | ---: |
| Central EEG before the cue | 53.13% (49.44 to 56.92) | 49.44% (45.69 to 53.15) | 51.83% (48.59 to 55.25) |
| Anterior EEG after the cue | 53.04% (49.87 to 56.41) | 55.42% (52.46 to 58.35) | 53.01% (49.46 to 56.74) |
| Shuffled personal labels, central EEG after the cue | Unchanged | 50.56% (49.85 to 51.28) | 56.46% (54.24 to 58.86) |

Anterior EEG alone carried predictive information for the personal classifier. The blend’s change versus personal calibration on these channels was −2.41 points (−5.36 to +0.62). The central pre-cue comparison gave +2.39 points (−0.83 to +5.80). Real versus shuffled calibration labels yielded +5.75 points (+1.53 to +10.26) for the personal classifier and +4.63 (+1.35 to +8.00) for the blend.

## Recording flow

We verified 192 recording digests for 64 development candidates. Six recordings failed the original reader or timing eligibility checks. The readable runs contained 2,788 cues, with 71 failing the amplitude screen and zero more removed for incomplete windows. A further 25 retained cues belonged to people who did not meet all three runs’ eligibility requirements. The 60 eligible people supplied 180 recordings and 2,692 trials.

| Role | Run 04 left / right | Run 08 left / right | Run 12 left / right |
| --- | ---: | ---: | ---: |
| 20 donors | 150 / 147 | 147 / 150 | 152 / 147 |
| 40 targets | 303 / 297 | 301 / 298 | 300 / 300 |

Only 594 donor cues from runs 04 and 08 contributed to the donor fit. Donor run 12 contributed to integrity and eligibility checks only. The 600 target trials from run 12 are the sole evaluation sample. No cues from another run substitute for missing measurements.

## How to read the comparison

The classifier distinguishes an instruction to imagine a left or right fist movement. All methods see exactly the same later run 12 trials. The donor classifier uses both earlier runs from 20 other development participants. Each personal classifier uses only that person's earlier recording or recordings. The blend averages the two continuous ridge outputs, then applies a single zero threshold. An additional calibration run changes the training data while leaving the test examples unchanged.

Balanced accuracy averages the two class recalls within person, then gives each of the 40 target people equal weight. Correction and loss counts weight trials equally. Corrections can exceed losses while some participants still fare worse. The paired intervals use 10,000 whole-target bootstrap samples conditional on these donors. Omitting one donor at a time measures sensitivity to a single donor. The range is no substitute for independent validation.

Pre-cue performance may reflect carryover or cue order. Anterior EEG may contain task information as well as artifacts. The dataset has no gaze labels for this comparison. The label check permutes only the target person's retained calibration labels, leaving class counts and test data unchanged. Shuffled personal models provide a diagnostic of chance performance. A shuffled blend still includes a donor trained on genuine labels. Its performance need not center on 50%. The aggregate reports repeated control counts separately. No repeated prediction contributes an extra person or trial to the primary denominator.

This is an exploratory reuse of one acquisition study. Eligibility depends on adequate retained trials of both sides in all three runs. It provides no estimate for people failing that screen. Differences across runs cannot establish a change of session, day or equipment. The study cannot establish neural origin, gaze independence, user intent or performance in an online device.

## Reproduction

Use the [transfer environment](../scripts/requirements-transfer.txt) and the existing private EEGMMIDB development files and verified [training tensors](../scripts/eeg_training_cache.py). Set `EDF` to the private folder with the pinned index and 192 candidate EDFs. Set `DEV` to the development NPZ file and `P` to a private output directory. The commands run offline. Only aggregate output leaves memory. The original EDF reader uses a temporary file for a single recording at a time. Keep the private caches outside the repository.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python tests/test_imagery_calibration.py
nice -n 15 python scripts/imagery_calibration.py "$EDF" "$DEV" > "$P/imagery-calibration.json"
```

The extraction checks the original file digests and ordered central waveform tensors, labels and group membership. The spectral check compares the real part of a complex covariance with a matrix product of separate real and imaginary components. An explicit whitening solution checks the generalized eigenvectors through the projected log variances. The ridge fits use independent normal-equation and augmented least-squares solutions. The code requires agreement of the signed predictions and repeats the participant bootstrap using frequency weights.

Schalk G (2009). [EEG Motor Movement/Imagery Dataset 1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, ODC Attribution 1.0. See Schalk et al. (2004), BCI2000, IEEE TBME 51, 1034–1043, and Goldberger et al. (2000), Circulation 101, e215–e220. No endorsement is implied.

The complete [aggregate report](../web/lib/imagery-calibration-evidence.mjs) includes all primary and secondary contrasts and control counts. SHA-256 of the sorted, indented JSON emitted by the script is `7c54ba3c8c881083b84cd75c378f428aadb9edcc3b0058c859fecb940f508591`. The compact JavaScript JSON representation has a different encoding. Cross-check both by comparing the parsed objects.

```sh
node --input-type=module - "$P/imagery-calibration.json" <<'JS'
import { readFileSync } from 'node:fs';
import { deepStrictEqual } from 'node:assert';
import { imageryCalibration } from './web/lib/imagery-calibration-evidence.mjs';
deepStrictEqual(JSON.parse(readFileSync(process.argv[2], 'utf8')), imageryCalibration);
JS
```

## Interactive comparison

Open **How much personal calibration helps** at `#research-labs/imagery-calibration`. Select the input or control, then the methods to compare. The paired interval describes the first method minus the second. The person counts and the left/right decision table show who benefited in aggregate and how often decisions changed. The shuffled-label comparison has 19,200 paired decisions across 32 repeats of the same 600 cues. Every person still contributes once to each mean and bootstrap draw.

**Export full aggregate JSON** includes all 17 comparisons. The compact export SHA-256 is `da32cd8fe98dfa06ec84e22041eafa8d900471d4201248f45170fcf21bdaeb76`. Run `node --test tests/imagery-calibration.test.mjs` to check provenance, pooled counts and the paired arithmetic. Run `python tests/imagery-calibration-browser.py` with Python Playwright and Chromium available to exercise keyboard selection and the exact export at desktop and mobile widths.
