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
