# Transfer of instructed hand classification across laboratories

This repository plan precedes feature extraction and scoring in Graz. The earlier
[PhysioNet scores](MOTOR-IMAGERY-RESULTS.md) are known. We inspected release
documentation, MAT field layout and event coding before this commit. This is
a conceptual replication with a frozen source model and a new target cohort.
It cannot establish that a participant complied or that a system reads intent.

## Data and endpoints

Use exactly the [previous study](MOTOR-IMAGERY-PROTOCOL.md) for source fitting,
including the same split, timing, quality gates and feature definitions. No
previously held-out participants are added to training. Require the published
source counts and confusion matrix for the primary post-cue classifier.

Test on all nine people and both days of [BNCI 001-2014, Graz 2a](https://bnci-horizon-2020.eu/database/data-sets),
18 MAT files. No target data for fitting, normalization or model selection in
transfer tests. Pin observed file hashes before scoring. Follow the
[experiment description](https://www.bbci.de/competition/iv/desc_2a.pdf)
and its Figure 3. Interpret MATLAB trial starts as one-based. Each of six
task runs must contain 12 occurrences each of classes 1 through 4, with
250 Hz sampling. Use class 1 left and 2 right. Exclude 3 and 4 from scoring
but retain the original preceding instruction and ordinal. Exclude marked
artifacts, incomplete windows and failed local amplitude checks as for source.
Require at least 20 retained trials per side per person per day and all nine
people. Stop and document any failed gate before changing a rule.

The cue starts two seconds after trial onset. Use [0, 2) s relative to trial
start as pre-cue and [3, 5) s as post-cue. This avoids the prior trial and
uses integer samples. Source post-cue starts 0.75 s after cue, target 1 s.
Use the same C3 and C4 local contrasts, periodic Hann and power integration
in both cohorts. Match electrodes by name. No resampling. Eye channels never
enter EEG models. Use the same retained trials for all comparisons.

## Prespecified comparisons

* Primary endpoint is person-mean balanced accuracy of the original post-cue
  ridge model trained only on PhysioNet and applied unchanged to pooled Graz
  days. Compute both day scores separately as secondary descriptions. Report
  pooled confusion, per-person wins/ties/losses versus 50%, equal participant
  percentile bootstrap intervals (10,000 draws, NumPy generator seed 742)
  and exact two-sided sign flips of the nine centered scores, absolute mean
  with 1e-12 tolerance. The test assumes symmetric independent differences.
  Resample people, never trials. Interpret the uncertainty cautiously at n=9.
* Transfer the original pre-cue and cue-history models. Previous class 3 or
  4 or start of run maps to 0. Retain previous labels across artifact rejection.
  The different sequence design makes history a diagnostic, not an optimal
  target-only estimate. Report paired differences versus these controls.
* Spatial model uses the ten shared channels (C3, FC3, CP3, C1, C5, C4, FC4,
  CP4, C2, C6), common average across these ten, same time windows and three
  bands. Compute real cross-spectral covariance from demeaned Hann-windowed
  epochs, divide by trace per trial per band. For each class average over
  training trials, shrink 10% toward I/10, solve the symmetric generalized
  eigenproblem left vs sum, and retain two filters at each extreme. Use log10
  projected variances floored at 1e-12 as 12 features in the same standardized
  ridge classifier (penalty 10). Fit separate pre/post filter banks. Compare
  to the original local model and to the spatial pre-cue model on both cohorts.
  No tuning or choosing a winner after inspection.
* Separate within-person calibration diagnostic on Graz only. Train on T and
  test on E for each person, using local and spatial post-cue, spatial pre-cue,
  history and EOG-only features (three channel means, standard deviations
  and linear slopes from the post-cue window). Compare to transfer on E. EOG
  may also contain brain signal. A low score cannot exclude ocular artifacts.
* Additional uncertainty analysis for spatial transfer. Bootstrap source people
  with replacement and refit the entire post-cue spatial model. For each refit
  resample target people with replacement and compare with the refitted local
  post-cue model on exactly those draws (10,000 pairs, seed 743). Keep both
  days together. This addresses training variability absent from the primary
  conditional intervals. All secondary comparisons are descriptive.

## Reproducibility and scope

Cross-check projections, band features and classifier decisions independently.
Store only aggregate evidence, software and file fingerprints in the repository.
Use access-controlled temporary storage for recordings. No individual scores,
feature arrays or model weights are released. Both tasks still use directional
visual cues and differ in hardware, timing, classes and trial selection.

Uses information from Schalk G (2009), [EEG Motor Movement/Imagery 1.0.0](https://doi.org/10.13026/C28G6P),
PhysioNet, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).
See Schalk et al. (2004), BCI2000, and Goldberger et al. (2000), PhysioNet.
Graz data by Brunner, Leeb, Müller-Putz, Schlögl and Pfurtscheller,
Institute for Knowledge Discovery, Graz University of Technology,
[CC BY-ND 4.0](https://creativecommons.org/licenses/by-nd/4.0/).
See [Tangermann et al. (2012)](https://doi.org/10.3389/fnins.2012.00055).
No redistribution of recordings or modified datasets. No endorsement implied.
