# EMN-2 human EEG pilot • protocol 1

Locked after inspecting the published abstract, schema, group counts and missingness,
before computing EEG outcomes. This internal analysis plan is exploratory. It
does not constitute independent preregistration or an external replication.

Use only the publicly released spectral summary table from Paul Andrew Frewen,
[EMN-2, Borealis V2](https://doi.org/10.5683/SP3/EM7LQJ) (CC0 1.0),
analysis sheets file 1173509, original CSV, SHA-256
`64c3e5f5307db70e164d80b455ddedfc8fbe8db03ddf33c8baa150328b09c629`.
Keep only participants with Issues=n and one PZ summary each for Pre and Post.
Exclude flagged people as a conservative choice. Do not impute. Expect 23 Real
and 12 Sham pairs. Do not use participant identity, group, questionnaire,
quality fields or row order as predictors. Report only aggregate metrics.

Primary question: can one PZ summary be classified as before or after the
session in an unseen participant? Pool both arms. Use the deposited theta,
lowAlpha, highAlpha, beta and lowGamma columns without further transformation
except training-fold standardization (population SD). Fit ridge least squares
with penalty 1 and targets −1/+1. Classify scores above zero as Post. Hold out
both observations of each person together. Report balanced accuracy, confusion
matrix, the constant Pre baseline (50%) and a two-sided 95% percentile interval
from 10,000 resamples of participants' paired out-of-fold scores (seed 701).
The interval is conditional on the fitted folds. Run 9,999 within-person
random label swaps (seed 702), refitting each fold. One-sided p uses add-one
correction and assumes exchangeability under the null. No parameter search.

Secondary descriptive check: report counts with increasing PZ lowAlpha
(8–10 Hz) by arm, counting ties separately. No causal interpretation.
Timing, session order, recording conditions, and artifacts may all contribute.
No diagnostic, raw waveform, BCI or sleep-stage performance claim.

External evaluation must use a distinct investigator group and participants,
the same preprocessing, units, timing and class definitions, with separate
documented authorization. Fit once on all eligible discovery pairs and
apply that frozen transform and classifier to the external cohort. Do not
recalibrate on the external data or treat the two study arms as independent labs.
