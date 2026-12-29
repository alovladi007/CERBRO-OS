# EEG did not improve prediction of relative fMRI scan differences

Adding EEG to a model that already knew which scan positions were
compared **increased mean squared error by 2.48%** in this replay.
The conditional 95% interval for gain ran from **−14.73% to +2.88%**.
It includes zero. The two models each picked the most different fMRI
pair correctly for 12 of 23 people. The aggregate cannot tell us whether
they succeeded for the same people.

The choice of baseline matters. The model with EEG beat a prediction
of equal distances by 1.20%. Knowing the pair positions alone beat that
same baseline by 3.59%. Only the first of the three planned checks for
a consistent gain passed in the table below.

| Prespecified check | Observed | Passed |
| --- | ---: | --- |
| Positive gain over equal distances | +1.196% | Yes |
| Lower 95% endpoint above zero against position only | −14.729% | No |
| Upper tail at most 0.05 after reassigning EEG | 0.39695 | No |

## What was held out

This [prespecified follow-up](https://github.com/alovladi007/CERBRO-OS/blob/4a5aece194f83b8f11b38603baefba9e8f8afb67/docs/SESSION-DISTANCE-PLAN.md)
reuses processed simultaneous EEG and fMRI connectivity estimates. In the
earlier [signed difference study](CONNECTOME-CONTRASTS-RESULTS.md) the
model compared the same connection across modalities. Here we ask which
session pairs differed most, allowing changes to occur on different
connections and in opposite directions.

Only the 64-channel 3 T group provided repeated scans. The readers
verified 75 sessions from 26 people and reproduced the
[within-person mean squared differences](FMRI-REPEATABILITY.md) over
72 pairs, 0.04249738 for fMRI and 0.00050851 for EEG. Three people with
two sessions had only one possible comparison each. Their measurements
entered this verification only.

The **23 people with three sessions** contributed 69 paired acquisitions.
Each person supplied three comparisons between released positions 1 and 2,
1 and 3, and 2 and 3. These 69 pairs share scans. They cannot serve as
69 independent observations. The released order does not establish dates
or intervals between scans.

We measured squared differences over 2,278 Desikan connections in fMRI
and over the same number of connections in each of five equally weighted
EEG imaginary-coherency bands. Within each person and modality, we divided
all three distances by their mean. A relative distance of one is typical
for that person's three comparisons. Absolute differences in variability
between people are outside this analysis.

For each held person the other 22 supplied mean fMRI distances for each
pair position. The EEG model added one fitted slope times the held
person's departure from the corresponding training EEG means. The model
had EEG from all three sessions. It had no fMRI from the held person at
prediction time. The equal-distance comparator always predicted one.

## Errors and largest-pair predictions

The target was the relative fMRI distance. We averaged squared prediction
errors over the three comparisons within a person, then equally over
people. Gain is one minus the ratio of the two mean errors. Positive
gain favors the model with EEG.

| Primary comparison | Mean squared error | Conditional 95% interval | Largest-pair credit out of 23 |
| --- | ---: | ---: | ---: |
| Position only | 0.020915771 | 0.014300814 to 0.031382499 | 12 |
| Position plus EEG | 0.021435309 | 0.014834893 to 0.033244849 | 12 |
| Equal distance | 0.021694670 | 0.015127362 to 0.029390727 | 7⅔ |

The primary gain was **−2.484%**. Subtracting error with EEG from
position-only error gave −0.000519538 (−0.003372927 to +0.000607499).
Adding EEG lowered error for eight people and increased it for 15, with
no ties. The mean fitted slope was −0.013705. Nineteen slopes were
negative and four were positive. Training sets overlap between folds.

Largest-pair credit is a separate descriptive check. Predicted and
observed maxima were unique for both fitted models. Equal distance tied
on all three choices for all 23 people and earned one third per person
under uniform tie breaking.

## Uncertainty and negative control

We drew 10,000 whole-person bootstrap samples with replacement. Every
draw met the support requirement. All copies of a held person were
excluded before refitting that fold. The intervals are linear 2.5th
and 97.5th percentiles conditional on the one acquisition group and
complete triplets. Resampling reduces the number of distinct people
in training.

Reassigning complete EEG triples across people preserved the order of
comparisons inside each triple. All models were refitted. **7,938 of
19,999** shuffled gains were at least as large as the observed primary
gain within the planned tolerance. Adding one to each count gives
7,939 / 20,000 = 0.39695. The shuffled mean was −2.637%, the median
−3.175% and the central 95% range −8.851% to +7.285%. This check assumes
people are exchangeable within the complete-triplet group.

## Pattern sensitivity

The descriptive analysis used one minus Pearson correlation across
connections, calculated separately within each EEG band before averaging.
This removes the effect of a uniform offset and positive scaling of each
map. It reused the same people, folds and bootstrap draws.

| Pattern comparison | Mean squared error | Conditional 95% interval | Largest-pair credit out of 23 |
| --- | ---: | ---: | ---: |
| Position only | 0.016031340 | 0.010711996 to 0.024032166 | 12 |
| Position plus EEG | 0.016320064 | 0.011216174 to 0.025066761 | 12 |
| Equal distance | 0.018265882 | 0.012163163 to 0.025645697 | 7⅔ |

Gain over position only was −1.801% (−16.135% to +4.612%).
The absolute error difference was −0.000288723 (−0.002516857 to
+0.000777414). Gains over equal distance were +12.233% for position
only and +10.653% with EEG. Adding EEG lowered error for seven people
and increased it for 16. All 23 slopes were negative with a mean of
−0.065782. There were no error ties or tied maxima except for the
equal-distance prediction. No second permutation test was planned.

## Limits and reproducibility

The earlier results were known before this exploratory reanalysis.
Session position controls only a shared average pattern. Motion, retained
sample duration, preprocessing, scanner conditions or other quality
differences could influence both modalities. These data cannot establish
visit drift, an underlying neural mechanism, performance at a new center,
future changes, equivalence, scan suitability or clinical utility.

The [published operator](https://github.com/alovladi007/CERBRO-OS/blob/d1d2a91e8882da24aeb2193644ac2f9d09278c51/scripts/session_distance.py)
checked the two reader paths, direct distance identities, generated
controls, invariance to common position changes and held-target
perturbations. Explicit refits checked both observed analyses, the first
32 bootstrap draws per analysis and the first 32 permutations. The
[aggregate receipt](SESSION-DISTANCE-RESULTS.json) preserves exact
numbers, assumptions, seeds and digests. The [tests](../tests/test_session_distance.py)
require only generated arrays and public code.

Two fresh, sequential processes returned exit code zero and byte-identical
output under Linux CPython 3.12.16, NumPy 2.3.5, SciPy 1.17.0 and one
numerical thread. Both ran within 180 CPU seconds and below 180 MiB.

| Process | Wall seconds | CPU seconds | Peak resident KiB |
| --- | ---: | ---: | ---: |
| First | 17.804 | 11.358 | 81,116 |
| Second | 9.792 | 9.113 | 81,116 |

- Aggregate SHA-256 `ed796f62110fa813e7c4bbdcbebe2c294898f94401c7c10b13d616b5b47c99d6`
- Operator SHA-256 `efaefd801dedbacd74de5bf09c2d9c30f3279040234a2a60ed003513d20454b8`
- Plan SHA-256 `e20cdbe6e94f2d33f1484de26c5240f1896eacf740a2ef3810b91502862ae13a`

For a permitted local copy, set `STATE_REPLAY_DIR` to the canonical
absolute private directory containing the full Desikan ZIP named in
the plan. Keep both run outputs private until verified.

```sh
set -eu
umask 077
export MALLOC_ARENA_MAX=2
python -I -B scripts/session_distance.py "$STATE_REPLAY_DIR" > "$PRIVATE_OUTPUT/pass-1.json"
python -I -B scripts/session_distance.py "$STATE_REPLAY_DIR" > "$PRIVATE_OUTPUT/pass-2.json"
cmp "$PRIVATE_OUTPUT/pass-1.json" "$PRIVATE_OUTPUT/pass-2.json"
cmp "$PRIVATE_OUTPUT/pass-1.json" docs/SESSION-DISTANCE-RESULTS.json
```

New analysis of processed connectivity estimates from Wirsich et al.,
[Zenodo v1](https://doi.org/10.5281/zenodo.3905103), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864).
No participant arrays, labels, predictions or individual scores are released.
