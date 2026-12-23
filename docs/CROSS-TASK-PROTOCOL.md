# Does an EEG classifier transfer between action and imagery?

Exploratory extension of the existing PhysioNet studies. Freeze this plan before
computing task scores. The imagery holdout has previously been studied. These
are within-dataset comparisons, with no new independent cohort.

## Input and grouping

Check all 1,526 EDF SHA-256 digests against the release index pinned by
physionet_fetch.py. Count channel samples separately from recordings, trials
and people. Runs 1 and 2 are baseline inventory only. For the other runs
use the original EDF clock, event, rest, amplitude and eligibility checks
from physionet_imagery.py. Require at least three trials per label in each
of three runs. Count exclusions at each stage.

| Contrast | Execution | Imagery | T1 | T2 |
| --- | --- | --- | --- | --- |
| Unilateral | 3, 7, 11 | 4, 8, 12 | Left fist | Right fist |
| Bilateral | 5, 9, 13 | 6, 10, 14 | Both fists | Both feet |

Use the existing participant hash split across every run. Within each contrast
restrict both training and testing to participants eligible in both modes.
Report the overlap. Fit separately on execution and imagery. Score each on both
modes of the same held-out participants. Do not tune on the evaluation people.
Cross-mode predictions and within-mode predictions for each target must use the
same trials. Never pool the two contrasts.

## Analyses

Use the ten-channel common spatial pattern classifier from eeg_transfer.py
with two-second windows starting at +0.75 or −2.25 seconds. Retain all three
bands, four components per band and ridge penalty 10. Include cue history
(previous instruction and cue position) as a separate comparator. Also fit a
ridge model with history, pre-cue and post-cue spatial features and compare
it with the same model without post-cue features. Learn spatial filters and
scaling on the designated training rows only. Independently check every
decision by Cholesky whitening and SVD ridge.

Primary descriptive contrast per target is cross-mode minus within-mode
post-cue balanced accuracy. Average recalls within person and people equally.
Also compare post-cue to pre-cue, post-cue to history, and combined to
history plus pre-cue on each route. Report class-specific paired errors.
Use shared participant draws within a contrast (10,000 bootstrap replicates,
NumPy default generator, seed 3701 for unilateral and 3702 for bilateral).
Report linear percentile 95% intervals conditional on fitted models. Report
pooled confusion counts separately. Check the original unilateral imagery
results on all originally eligible people before restricting to the intersection.

These contrasts are exploratory without multiplicity adjustment or training
resampling. Cue order, visual direction, eye movements and muscle activity
can drive prediction. A cue label cannot verify performed or imagined action.
No clinical or control-system use. Release aggregates only.

Uses information from [Schalk G (2009), EEG Motor Movement/Imagery Dataset
v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, RRID SCR_007345,
[ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).
Credit Schalk et al. (2004), BCI2000, and Pollard et al. (2026), PhysioNet.
