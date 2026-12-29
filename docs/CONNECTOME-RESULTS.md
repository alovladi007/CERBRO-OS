# EEG to fMRI across imaging centers

**The training mean had lower error than the five-band EEG model at every held-out center.**
This is a negative result for individual prediction under this protocol.
It does not refute group-level relationships between EEG and fMRI.

The [frozen protocol](CONNECTOME-PROTOCOL.md) was committed at
`941a3f11f60602d56320b1d80a5e1f2e581047fc`. All five archives matched the
publisher's MD5 values and the project SHA-256 pins. The 121 full sessions
represent 72 people. Averaging within person avoids giving multiple sessions
extra weight. Each outer test fold consists of an entire acquisition cohort.

| Held-out acquisition | People | Model MSE | Training mean MSE | Relative gain |
| --- | ---: | ---: | ---: | ---: |
| 1.5 T, 64 electrodes | 16 | 0.038520 | 0.036073 | -6.78% |
| 3 T, 64 electrodes | 26 | 0.028517 | 0.023393 | -21.91% |
| 7 T, 64 electrodes | 9 | 0.057457 | 0.056932 | -0.92% |
| 3 T, 256 electrodes | 21 | 0.064157 | 0.048526 | -32.21% |
| Equal center weights | 72 | 0.047163 | 0.041231 | -14.39% |

The percentage increase in mean squared error was 14.39% (conditional
participant bootstrap interval 11.56–17.91%). Mean correlation across
edges was 0.526 for model predictions and 0.584 for the training mean.
Matched predictions improved on mismatched predictions within center by
only 0.34%. Of 99,999 within-center permutations, 25,048 performed at
least as well (plus-one p = 0.25049). This check preserves site effects
and reassigns the target rows in both fitting and testing. It assumes
exchangeability within each center. Center, scanner strength, montage
and population differences cannot be disentangled here.

The primary comparison used 2,278 edges and five-band imaginary coherency
from the full Desikan series. Results for 10,878 Destrieux edges, the
duration restriction, amplitude envelopes, individual bands and reverse
prediction are descriptive. The cohorts overlap between analyses. The
alternate atlases and durations do not add participants.

The [repeat-session analysis](FMRI-REPEATABILITY.md) examines variation
before within-person averaging. Only the 64-channel 3 T group has multiple
sessions per person.

## Use the workspace

Open **Research laboratories → Explore connectivity** at
`/app/#research-labs/connectome`. Select a region pair by row and column,
or click a cell to inspect its value. Only full-record, center-balanced
group means are shown on the maps. Discrete legend colors differ by
measure. Neither a large edge nor a high model correlation implies a
causal connection. The matrices use the upper triangle by row and omit the
diagonal. The underlying study supplies processed connectomes. This
analysis cannot verify original image registration or remove residual motion.

The **local series** tool accepts preprocessed regional time series with
a header and one frame per row. Use UTF-8 comma- or tab-separated numeric
columns. Prefix region names with `roi_` and optional confounds with
`confound_`. An optional `keep` column takes 0 to exclude or 1 to retain.
Do not enter participant identifiers. Use 3–160 regions, up to 24 confounds
and 5,000 frames, maximum 8 MiB. Missing cells, rank deficiency or a
constant residual cause a failure. Every interval needs at least 20 retained
frames and 10 residual degrees of freedom. The split is at the acquisition
midpoint before censoring. Each fit regresses the intercept, original frame
index and specified confounds by reorthogonalized Gram–Schmidt. Pairwise
residual correlations are descriptive, without autocorrelation adjustment
or significance tests. Motion estimation, slice timing, registration, atlas
alignment, temporal filtering and denoising choices are upstream responsibilities.

A dedicated local worker returns only the private correlation summary. It
sends no measurements to the Node API and creates no project history. The
optional local JSON export includes the input hash, names and matrices.
Keep this export private. Group export is a separate action.

## Reproduce

Use the environment and private directories in [EEG transfer](EEG-TRANSFER-RESULTS.md).

```sh
python scripts/connectome_fetch.py "$P/connect"
OPENBLAS_NUM_THREADS=1 python scripts/connectome_study.py "$P/connect" > "$P/connect.json"
```

The [independent check](../scripts/verify_transfer.py) reproduced full
Desikan predictions with scikit-learn and matched the permutation loss to
eight direct refits. Browser tests check the complete and two half-scan
correlation matrices against NumPy least squares on generated censored series.

New analyses and averages of [Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit the
[NeuroImage article](https://doi.org/10.1016/j.neuroimage.2021.117864).
Group data only. No endorsement or clinical application implied.

## Exploratory nested model selection

After seeing the primary failure, we [specified a follow-up](CONNECTOME-SHRINKAGE.md)
in commit `c79edbcb77ba3969332bc57d31a16ee13cc468e8`. Within each training set
we held out one of the three centers in turn to choose among five penalties
and the mean. All scaling was refitted inside each fold. The 1.5 T and
64-electrode 3 T outer tests selected the mean. The other two selected a
penalty of 100. With this procedure, the increase in MSE fell from 14.39%
to 0.068%. The training mean remains the simpler benchmark.

Across 10,000 center-stratified participant resamples of the entire procedure,
the median gain was zero with a central range of −0.246% to +0.175%.
This describes sensitivity to the observed people, not new imaging centers.
We found no reliable individual prediction advantage. Inspect the loss and
selection tables in the workspace or reproduce the analysis locally.

```sh
OPENBLAS_NUM_THREADS=1 python scripts/connectome_nested.py "$P/connect" > "$P/nested.json"
```

### Verify the primary analysis in your browser

Choose the original Desikan archive from the public release in **Explore
connectivity**. The worker checks the entire ZIP digest before reading
the MATLAB matrices. It reconstructs each person's paired averages and
the four held-out predictions in memory. It checks individual center losses
against the aggregate reference, then terminates. It does not recompute
permutations, alternative atlases or nested selection. The replay needs
a browser with Web Crypto and raw DEFLATE support. Run the browser check
against the same verified download directory with

```sh
CONNECTOME_PRIVATE="$P/connect" python tests/connectivity-browser.py
```

## Sensitivity to the evaluation population

Under **Compare held-out centers**, change the atlas, measure and prediction direction. The next section recalculates the gains under equal-center and equal-person weights. The published primary analysis gives centers equal weight. The alternative uses 16, 26, 9 and 21 people in acquisition order. It keeps the fitted models, within-person session averaging and source data fixed.

For each center, multiply baseline MSE minus model MSE by its normalized weight, then divide by the weighted baseline MSE across centers. These contributions sum to the gain. Averaging four ratios directly would answer a different question. The omission analysis gives one center weight zero and renormalizes the other three. No fold is refitted, so an omitted center can still have contributed training data to the other models.

| Primary EEG to fMRI evaluation | Gain vs training mean |
| --- | ---: |
| Equal centers | −14.39% |
| Equal people | −18.60% |
| Omit 1.5 T, 64 channels from equal-center average | −16.52% |
| Omit 3 T, 64 channels | −13.14% |
| Omit 7 T, 64 channels | −21.48% |
| Omit 3 T, 256 channels | −6.96% |

The fixed primary model has excess error under every omission. In the exploratory reverse prediction of full-length Destrieux imaginary coherency from fMRI, equal-center gain is +0.45% and equal-person gain is −0.92%. The direction of that small difference depends on the intended evaluation population.

The primary view also checks the exploratory nested model by taking the minimum of each inner validation row and checking its choice against the saved report. The corresponding choice was repeated in 93.44%, 66.47%, 56.92% and 39.49% of the 10,000 original refits. These are frequencies of model selection, separate from accuracy. The analysis recomputes aggregate quantities without rerunning training or bootstrapping.

Run `node --test tests/center-sensitivity.test.mjs` to reconstruct 16 comparisons, check omission denominators and independently expand center means by participant counts.
