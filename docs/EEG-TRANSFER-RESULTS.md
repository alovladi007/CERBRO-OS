# Independent motor imagery transfer

Open **Research laboratories → Explore EEG transfer** at
`/app/#research-labs/eeg-transfer`. This study predicts the side of a visual
instruction. The strongest personal diagnostic used only eye channels.

## First external cohort

We [fixed the comparison](EEG-TRANSFER-PROTOCOL.md) in GitHub commit
`2601ed3a813e535deb79faaf81e02bbfc05a9413` before extracting or scoring the new
dataset. All 327 PhysioNet recordings matched the original checksum list.
The local power model reproduced the [original study](MOTOR-IMAGERY-RESULTS.md)
on 1,918 held-out trials, including all four confusion counts. Training still
uses only 2,692 trials from 60 eligible people. The spatial models use
frequency-specific common spatial patterns across the ten shared electrodes.
All learned transforms and ridge coefficients are fixed before external use.

The 18 Graz files totaled 779,873,919 bytes. The lock contains observed SHA-256
digests, not publisher signatures. Of 5,184 instructed trials, 2,592 involved
feet or tongue. Of 2,592 hand cues, 246 were marked as artifacts. The remaining
2,346 passed timing and amplitude checks. All nine people passed day-level
eligibility. The partition by day is T (1,163 trials) and E (1,183 trials).
Labels are imbalanced after screening. Scores average the two recalls within
each person then average people equally. Intervals resample people, keeping
both days together.

| Model | PhysioNet holdout | Graz both days | Day T | Day E |
| --- | ---: | ---: | ---: | ---: |
| Original local post-cue | 57.06% | 59.48% | 59.11% | 60.04% |
| Local pre-cue | 53.79% | 50.03% | 51.11% | 49.27% |
| Cue history | 74.39% | 53.10% | 52.95% | 53.27% |
| Spatial post-cue | 59.00% | 64.71% | 64.78% | 64.77% |
| Spatial pre-cue | 53.77% | 49.64% | 51.80% | 47.61% |

The primary external estimate was 59.48% (conditional 95% interval 53.08–67.09%).
Seven people scored above 50% and two below. The two-sided exact sign-flip
p-value was 0.015625 under the symmetry assumption. There were 611 correctly
classified left cues out of 1,165 and 793 correct right cues out of 1,181.
The spatial change was +5.23 percentage points (conditional paired interval
+1.70 to +8.53). When training people were also resampled and all transforms
refitted 10,000 times, the paired interval widened to −0.63 to +9.31.
The apparent advantage is sensitive to training composition.

**Separate personal calibration.** With T for training and E for testing in
each person, local EEG scored 64.92%, spatial EEG 73.00% and eye channels
alone 74.66%. The eye-only control used means, standard deviations and
slopes, with no EEG leads. Ocular channels can also contain neural activity.
Both datasets pair left/right prompts with the imagined hand. This design
cannot distinguish a visual or ocular response from motor imagery.

## Reproduction

Use Python 3.12 and the versions in the [research environment](../scripts/requirements-transfer.txt).
Read the source terms before retrieval. Commands assume a shell in the repository
and an existing private parent outside the repository. The fetch commands
require a network connection. Analysis is offline. The cache and any temporary
files must remain private. Do not publish records or weights.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1
P="$HOME/cerebro-transfer"
mkdir -p "$P"
python scripts/physionet_fetch.py --imagery "$P/phys"
python scripts/graz_fetch.py "$P/graz"
python scripts/eeg_transfer.py "$P/phys" "$P/graz" > "$P/graz.json"
python scripts/connectome_fetch.py "$P/connect"
python scripts/verify_transfer.py "$P/phys" "$P/graz" "$P/connect"
```

The independent implementation whitened the spatial eigenproblem with a
Cholesky factor, solved the ridge problem with scikit-learn SVD, and agreed
on all 28,418 decisions in the source holdout, transfer and calibration tests.
Generated spectral fixtures compare to direct Fourier sums. Independent
arithmetic checks are distinct from replication by another research team.

## Sources

Uses information from [Schalk G (2009), EEG Motor Movement/Imagery v1.0.0](https://doi.org/10.13026/C28G6P),
PhysioNet, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).
Credit Schalk et al. (2004), BCI2000, and Goldberger et al. (2000), PhysioNet.
[BNCI 001-2014](https://bnci-horizon-2020.eu/database/data-sets), Brunner,
Leeb, Müller-Putz, Schlögl and Pfurtscheller, Graz University of Technology,
Institute for Knowledge Discovery, [CC BY-ND 4.0](https://creativecommons.org/licenses/by-nd/4.0/).
See [Tangermann et al. (2012)](https://doi.org/10.3389/fnins.2012.00055).
No redistribution of modified datasets or endorsement by the source teams.

## Second external cohort

The [Cho evaluation](CHO-TRANSFER-PROTOCOL.md) and [gain amendment](CHO-GAIN-AMENDMENT.md)
were both committed before target scoring. All 52 original MAT downloads
matched the recorded sizes and ETags, totaling 10,704,036,837 bytes. The
subsequent SHA-256 pins identify the observed original data and each reduced
numeric cache. They are project fingerprints, not signatures from GigaDB.

The initial amplitude check stopped with **zero eligible participants**.
A secondary source reported a gain of 32. Dividing EEG values by 32 before
the original fixed physical check produced the amended results below.
This assumption matters for exclusions. The authors flagged 746 trials for
muscle activity and 30 for voltage, including one in both sets. Of 10,520
trials, 775 were removed by these flags, 32 by amplitude and 37 by the
minimum count per hand. Fifty people contributed 9,676 trials.

| Decoder | Balanced accuracy | Setting |
| --- | ---: | --- |
| Spatial EEG after cue | 59.32% | Frozen PhysioNet model |
| Spatial EEG before cue | 51.14% | Frozen PhysioNet model |
| Local EEG after cue | 55.34% | Frozen PhysioNet model |
| Local EEG before cue | 50.10% | Frozen PhysioNet model |
| Muscle channels after cue | 51.18% | Train on other Cho participants |
| Muscle channels before cue | 50.03% | Train on other Cho participants |

Forty-four people exceeded 50% with the spatial model, one tied and five
were below. The conditional interval was 56.82–62.10%. The Monte Carlo
sign-flip p-value was 0.00001 under symmetry. Refitting both models while
resampling both groups gave a 95% range of +1.06 to +5.88 percentage
points for the spatial advantage. Using only the authors' artifact flags
retained 9,708 trials from the same number of people and gave 59.31% for
the spatial model. Neither result resolves the visual cue confound.

The training-size comparison sampled 2,000 orders of training people. The
median spatial score at 5 versus 50 training people was 55.40% versus
59.24% for Cho and 59.51% versus 64.48% for Graz. No subset was used
to replace the full model. Within each file the source stored left and
right trials separately, so previous instructions cannot be reconstructed
without leaking the target. No cue-history score is shown for Cho.

```sh
python scripts/cho_fetch.py "$P/cho"
python scripts/cho_study.py "$P/phys" "$P/graz" "$P/cho" > "$P/cho.json"
python scripts/verify_cho.py "$P/phys" "$P/cho"
```

The acquisition processes one MAT file at a time in memory and keeps a
private cache of only ten EEG and four EMG channels, onset markers and
artifact indices. Allow about 2.2 GB for this cache in addition to the source
files from the earlier steps. No questionnaire, demographics or overt
movement trials are used.

Credit [Cho H, Ahn M, Ahn S, Kwon M and Jun SC (2017), GigaDB](https://doi.org/10.5524/100295)
and [their GigaScience article](https://doi.org/10.1093/gigascience/gix034).

The numerical check independently reconstructed the accepted trial indices,
compared 208 pre/post-cue transforms against direct Fourier sums and confirmed
all 58,056 model decisions with independent linear algebra. Both checks reuse
the released channel-order assumption. They do not validate that assumption.

## Follow-up on eye-channel signals

The [exploratory analysis](GAZE-PROTOCOL.md) was specified in
`a7a825e7d2d834ae6ae4c65bc6662c38b7a29d76` after the initial Graz results.
The nine personal models saw day T only during training. On day E the
projection removed 35.7% of centered EEG sum of squares after the cue
and 37.4% before it. These percentages describe a linear relationship.
They cannot assign the activity to a physiological source.

| Model | After cue | Before cue |
| --- | ---: | ---: |
| Spatial EEG | 73.00% | 46.82% |
| Eye summaries | 74.66% | 49.89% |
| Residual EEG | 70.41% | 48.62% |
| Projected component alone | 55.79% | 50.50% |
| Residual EEG and eye summaries | 80.85% | 49.78% |

After projection the EEG result fell 2.58 percentage points (paired 95%
interval −4.26 to −1.08). Combining residual EEG with eye summaries improved
on eye summaries by 6.19 points (−2.31 to +17.03). Both comparisons use
the same 1,183 trials. Each interval resamples people with the fits held
fixed. The projection and the eye-only model use different features. The
latter includes mean, standard deviation and slope, which may capture slow
movement absent in the spatial bands. The combined score uses personal
calibration and eye channels. It is unsuitable as an EEG transfer score.

The original personal models reproduced exactly. Each of 11,830 new trial
decisions across the ten comparisons agreed with scikit-learn's SVD solver.
To reproduce with the earlier aggregate transfer JSON and verified Graz
folder, run

```sh
OPENBLAS_NUM_THREADS=1 python scripts/gaze_sensitivity.py "$P/graz" "$P/graz.json" > "$P/gaze.json"
```
