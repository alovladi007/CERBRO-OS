# Independent replay of the eight-person motor imagery pilot

December 30, 2026 · Retrospective research check

The saved pilot's README, benchmark text and result are known. Its reported held-out confusion matrix is [[8, 37], [0, 45]] in T1, T2 order, with **58.89% pooled balanced accuracy** on 90 trials. Freeze this plan before measuring the EEG or scoring new controls. Do not run the archived code.

## Source and split

Use only the saved 34,289,026-byte ZIP with SHA-256 `084df384caf4acb7847cadbd24f52a9b472440c65b81e1b4df221a01476ca8ba`. Verify its exact member set, checksum inventory, all 24 distinct EDF payloads and the archived design and result. Reject changed, missing, repeated or extra entries. The archive digest fixes the saved bytes. It cannot independently authenticate the publisher's release manifest.

Use the original three imagined left/right fist runs 04, 08 and 12 per person in filename order. Train on the first six people and hold out the last two, keeping all runs together. Require 270 training and 90 evaluation trials for the original task. Verify EDF+C clocks, 64 EEG leads at 160 Hz, signal calibration and T0/T1/T2 timing. Compare the three selected traces and annotations against an independent reader before scoring. No acquisition, resampling, refitting on held-out people or threshold tuning.

## Locked comparisons

1. Retain T1 (left) and T2 (right) annotations with duration at least three seconds and a complete 400-sample window starting at the nearest sample to onset plus 0.5 seconds, ties to even. Use unfiltered C3, Cz and C4 in microvolts. Compute one-sided Welch density with four overlapping 160-sample periodic Hann segments, 80-sample stride, constant detrending and mean averaging. Sum 1 Hz bins in [8,13) and [13,30), add 10⁻¹² and take natural logs in band-major order. Check every feature against a direct Fourier sum within 10⁻¹⁰ absolute tolerance.
2. Fit a training-only population standardizer and L2 logistic regression with C = 1, intercept, L-BFGS and at most 1,000 iterations using scikit-learn 1.8.0. Require convergence and identical held-out decisions under both spectral implementations. Check the original split, confusion counts and pooled balanced accuracy against the archived result. Stop on any disagreement.
3. For a new timing control, require a complete [−3,−0.5) second window inside immediately preceding T0 rest, allowing one sample of timestamp rounding. Exclude gaps and overlaps. Fit the same pipeline separately on paired pre- and post-cue windows, restricting **both training and test** to matched trials. As an instruction-only control, use previous task side (−1 left, +1 right, 0 at run start) and one-based task ordinal, determined before exclusions. Require all eight participants and both classes per participant for paired scoring. If unsupported, report the retained counts and withhold the controls.

Report only group counts, confusion matrices (actual rows, predicted columns), side recalls, pooled balanced accuracy, paired differences and numbers of improved and lost decisions. Keep the archive and all individual information, features and model parameters outside Git and browser assets. Verify a second independent process produces identical aggregate bytes.

This is an overlapping subset of the [327-file motor imagery study](MOTOR-IMAGERY-RESULTS.md), which has different eligibility, features, split, estimator and participant weighting. The two held-out people here cannot support a population interval, independent cohort claim or clinical inference. Visual cues, eye or muscle activity, prior instructions and trial order remain possible explanations. Correctly classifying an instruction does not establish voluntary control.

Uses information from [Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet](https://doi.org/10.13026/C28G6P), [Open Data Commons Attribution License 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). Credit [Schalk et al., BCI2000 (2004)](https://pubmed.ncbi.nlm.nih.gov/15188875/) and [Goldberger et al., PhysioNet (2000)](https://doi.org/10.1161/01.CIR.101.23.e215). No endorsement is implied.
