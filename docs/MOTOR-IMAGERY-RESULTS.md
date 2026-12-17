# Predicting instructed fist imagery in previously unseen participants

**The trial sequence is the strongest predictor in this comparison.** In 43 held-out people, the post-cue EEG decoder achieved 57.06% participant-mean balanced accuracy. The previous instruction and trial position alone achieved 74.39%. Higher scores than a 50% constant classifier cannot establish that a system decoded intent.

Open **Research laboratories → Open motor imagery study** at `/app/#research-labs/motor-imagery`. Choose among five models, inspect confusion counts and uncertainty intervals, compare pre-cue and post-cue power, or verify the study locally.

## Source, attribution and design

Uses information from [Schalk G, EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet, 2009](https://doi.org/10.13026/C28G6P) made available under the [Open Data Commons Attribution License v1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). Credit [Schalk et al., BCI2000, 2004](https://pubmed.ncbi.nlm.nih.gov/15188875/) and [Goldberger et al., PhysioNet, 2000](https://doi.org/10.1161/01.CIR.101.23.e215). This analysis is independent of the source authors. The data are openly accessible with attribution obligations.

The [original protocol](MOTOR-IMAGERY-PROTOCOL.md) was committed at `9aabb1f5ab3c676ce73a0f6f459f330a7ced7f14` before scoring. It fixes [runs 04, 08 and 12](https://mne.tools/stable/generated/mne.datasets.eegbci.load_data.html) and uses [PhysioNet's label mapping](https://physionet.org/content/eegmmidb/1.0.0/). T1 and T2 designate a left and right fist instruction only in the selected runs. The [follow-up plan](MOTOR-IMAGERY-CONTROLS.md) was committed at `a3783afdc8ddfcac3a8a8c0ab19dc210f2731038` after observing the sequence effect. Adding those diagnostics reproduced the original scores exactly.

## Accounting for every recording

* All 327 files matched the publisher's SHA-256 index, totaling 833,940,288 bytes. Nine recordings declared 128 Hz and failed the fixed 160 Hz requirement. No resampling. Duration and event boundaries depend on the declared acquisition clock.
* The other 318 recordings contained 4,768 task annotations. Three windows failed timing checks and 99 failed amplitude screening. Participant eligibility removed 56 further trials. Six of 109 people were excluded overall. Complete-case selection may limit generalization.
* The same participant assignment used for the resting benchmark produced 60 eligible training participants with 2,692 trials and 43 test participants with 1,918 trials. No mixing of a person's runs across these groups. The held-out people are unseen during imagery fitting. The earlier resting study used the same source and participant partition.
* A local spatial contrast at each of C3 and C4 subtracts the mean of four neighboring electrodes. The features are left-minus-right log powers in the 8–13, 13–20 and 20–30 Hz bands. The −2.25 to −0.25 s control and +0.75 to +2.75 s task window share no samples. The same retained trials are used throughout. The pre-cue control uses post-cue quality to select the common sample and therefore is not a prospective forecast.

## Measured outcomes

| Model | Test trials | Person-mean balanced accuracy | Participant bootstrap 95% | Above / tied / below 50% |
| --- | ---: | ---: | ---: | ---: |
| Post-cue EEG | 1,918 | 57.06% | 54.03–60.31% | 30 / 3 / 10 |
| Pre-cue EEG | 1,918 | 53.79% | 51.89–55.79% | 28 / 7 / 8 |
| Cue history only | 1,918 | 74.39% | 72.91–75.83% | 43 / 0 / 0 |
| General model on run 12 | 641 | 55.43% | 51.54–59.60% | 23 / 6 / 14 |
| Personal calibration on runs 04 and 08, test on 12 | 641 | 58.91% | 54.50–63.51% | 29 / 3 / 11 |

The primary confusion counts were 555 correct left cues of 971 and 546 correct right cues of 947. Scores average recall across sides within each person, then across people. Pooled trial counts need not give the same percentage. The two-sided sign-flip Monte Carlo p-value against 50% was 0.00003, under a symmetry assumption. It is not a test of imagery specificity. Intervals hold the trained models fixed.

The post-cue difference versus pre-cue EEG was +3.27 percentage points (paired 95% interval −0.04 to +6.69). The post-cue difference versus history was −17.33 points (−20.59 to −13.87). Personal calibration changed run 12 performance by +3.49 points (−0.61 to +7.54). The timing and calibration intervals both include zero.

## What the control revealed

Of the 1,791 retained test cues with a previous instruction, 1,366 switched sides and 425 repeated. A previous instruction predicts the next cue in this particular design. The 76.27% switch fraction excludes first cues and weights trials equally. It measures a different quantity from balanced accuracy. The control receives previous instruction labels, which may be unavailable during real-world operation.

A post hoc logistic model using cue history and pre-cue EEG had participant-mean log loss 0.5581 nats per trial. Adding post-cue EEG reduced it to 0.5425. The paired improvement was 0.0156 nats (95% interval 0.0028–0.0300). This exploratory result is consistent with a small amount of additional predictive information conditional on these controls. It does not identify its source. Visual targets, eye movements, actual movements and other sequence effects can contribute. The study needs independent replication with balanced cue transitions, measured compliance and a control separating visual direction from imagined hand.

## Reproduce

Use a private directory outside the application and Git, with temporary files on private storage. The reference used Python 3.12, NumPy 2.3.5, SciPy 1.17.0 and MNE 1.10.2. Review the release terms before downloading. The analysis can run offline.

```sh
umask 077
export IMAGERY_PRIVATE="$HOME/cerbro-imagery-v1"
python scripts/physionet_fetch.py --imagery "$IMAGERY_PRIVATE"
OPENBLAS_NUM_THREADS=1 python scripts/physionet_imagery.py "$IMAGERY_PRIVATE" > "$HOME/imagery-report.json"
```

Run `npm start` and open `http://127.0.0.1:4700/app/#research-labs/motor-imagery`. Select exactly SHA256SUMS.txt and the 327 EDF files. The local worker verifies hashes and independently parses EDF+ annotations, computes the spatial contrasts, Fourier transforms and ridge predictions. Saving verification records an aggregate result fingerprint locally. The browser does not submit files to the server. The reference run matched Python on the cohort audit, feature summaries, all five confusion matrices and person-mean scores. Intervals, the sign-flip test and exploratory follow-up are Python outputs. An additional scikit-learn 1.8.0 check used StandardScaler, Ridge with SVD and LogisticRegression with C = 0.1. It matched every ridge decision and the logistic decision scores to numerical tolerance. Computational agreement is distinct from site replication.

Run `python tests/motor-imagery-browser.py` with Playwright Chromium. The environment variable above enables full local verification including cancel/retry, history and request checks. Without the variable, CI runs UI, export and rejection checks without downloading recordings.

## Aggregate API

On the Node server, `GET /api/v1/eeg` lists the public study bundles. `GET /api/v1/eeg/motor-imagery` and `GET /api/v1/eeg/baseline` return the respective aggregate JSON. Compare SHA-256 of the response bytes, including the final newline, with the catalog and the `X-Content-SHA256` header. This identifies the served version. It is not an independent digital signature. Only these two fixed resources are served. No query supplies a file path, individual result or recording. Static hosting uses bundled reports directly.
