# Missing sensor and short gap experiment

Freeze this analysis before inspecting reconstruction errors. This is an
original baseline motivated by the half-second EEG patches in
[Banville et al., Appendix A.4](https://github.com/facebookresearch/universal-brain/blob/8bb91c7dfe6336eb3839436aee4568d4b9bad0ed/paper/universal_brain_model.pdf).
It uses no pretrained model, embeddings or task labels as features. It is
separate from the fixed encoder experiment. Previous cue results are known.

## Sample and target

Use the [EEGMMIDB](https://doi.org/10.13026/C28G6P) development split only.
Verify each input and reproduce the pinned normalized training tensors,
including participant grouping and order. Require 60 people and 2,692 kept
trials. Keep the 43 test participants sealed. Reuse the existing timing,
eligibility and amplitude screen. That screen sees the full trial, so the
experiment estimates recoverability among already accepted trials only.

Read the original ten sensors in microvolts, with no additional channel
referencing or full-window scaling. In each two-second window divide each
sensor into four separate blocks of 80 samples at 160 Hz. The target is
log(max(1e-6, population standard deviation in microvolts)) per block,
using the natural logarithm and centering each block separately. Fit
separate predictors for C3 and C4 at each of four positions. Pool all
eight errors equally. Never build predictors from the normalized cache.
A common average or full-window normalization could leak a masked value.

## Comparison

Use five folds by the pinned training participant ordinal modulo five.
In every fold and position predict from the training mean, the other
nine sensors at that time (whole target sensor absent), the three other
times at that sensor (single gap), or both those sets (single gap).
Use an unpenalized intercept, standardize features using training means
and population deviations only, and fit ridge regression with objective
mean squared error plus 0.01 times the sum of squared slopes. Set scales
below 1e-12 to one. No tuning or fold selection.

The primary contrast uses the nine concurrent sensors versus the training
mean 0.75 to 2.75 seconds after the cue. Repeat before the cue from −2.25
to −0.25 seconds. Report mean squared errors averaged over targets within
trial, then trials within person, then people equally. Express relative
reduction as one minus the ratio to the mean baseline error. Show the
range of fold reductions. Require independent least-squares reproduction
of predictions and scores. These ranges describe folds with overlapping
training sets and are not intervals for new participants.

## Limits

Concurrent electrical activity, the acquisition reference, shared noise
and person-specific amplitude may explain recovery. Both sides of a gap
are available. The task is offline, has artificial missingness and tests
neither waveform restoration nor cue decoding. No patient-level output,
held-out evaluation, pretrained-model result or cross-device claim.
Credit Goldberger et al. and Schalk et al. as in the source study.
