# Repeat-session differences in paired EEG and fMRI

Within the 64-channel 3 T acquisition group, the fMRI connectivity of the
same person differed less across sessions than the connectivity of two
different people. The mean squared difference across edges was **33.52%
lower** within a person. The secondary five-band EEG comparison showed a
**60.67% lower** mean squared difference.

Only this acquisition group had repeated sessions. This comparison describes
variation within each modality. The [previous cross-center prediction result](CONNECTOME-RESULTS.md)
still favors the training mean over the individual EEG model.

## Primary Desikan analysis

We followed the [repeat-session protocol](FMRI-REPEATABILITY-PLAN.md) frozen
at [0cf7e07](https://github.com/alovladi007/CERBRO-OS/commit/0cf7e07666a9e7b8609e6ad792002475112ca656).
The full Desikan archive contains 68 regions and 2,278 distinct undirected
edges per matrix. EEG imaginary coherency includes five equally weighted
frequency bands. The two measurement scales differ.

| Measure | Within-person MSE | Same-site between-person MSE | Reduction | Conditional 95% interval |
| --- | ---: | ---: | ---: | ---: |
| fMRI | 0.04249738 | 0.06392316 | 33.52% | 28.39%–38.53% |
| EEG imaginary coherency | 0.00050851 | 0.00129278 | 60.67% | 52.15%–68.92% |

The reduction is one minus the ratio of the two errors. Each person's
mean over their session pairs receives equal weight. Each distinct person pair
receives equal weight in the between-person comparison. A participant
bootstrap with 10,000 resamples preserves the session groupings. The
intervals apply to the observed acquisition group. They do not support
extrapolation to other scanners, separate cohorts or prospective prediction.

| Acquisition | People | Sessions | People with repeats |
| --- | ---: | ---: | ---: |
| 64 channels, 1.5 T | 16 | 16 | 0 |
| 64 channels, 3 T | 26 | 75 | 26 |
| 64 channels, 7 T | 9 | 9 | 0 |
| 256 channels, 3 T | 21 | 21 | 0 |
| **Total** | **72** | **121** | **26** |

Twenty-three people had three sessions and three had two. That yields
72 within-person session pairs and 325 distinct pairs of eligible people.
Across those 325 pairs, there were 2,703 cross-person combinations of
sessions. Reusing sessions does not increase the independent sample size.

The source stores an empty MATLAB array in the session-name field for all
46 single-session people. The first parser rejected this representation.
We retained these people in coverage counts only. The revised parser still
requires unique, nonempty session names for every person contributing to
the comparison. Every fMRI vector is checked for duplication. We made no
inferences about the ordering or elapsed time between sessions.

## Source and replay

We verified all 33,881,215 bytes of the full Desikan archive against the
[project digest](../scripts/connectome.lock.json). The aggregates use NumPy
2.3.5 and SciPy 1.17.0 with one BLAS thread. In a private environment
with the [pinned intake](FMRI-REPEATABILITY-PLAN.md) complete, run

```sh
umask 077
OPENBLAS_NUM_THREADS=1 python scripts/fmri_repeatability.py "$PRIVATE_CONNECTOMES" desikan > "$PRIVATE_CONNECTOMES/desikan-report.json"
OPENBLAS_NUM_THREADS=1 python scripts/verify_fmri_repeatability.py "$PRIVATE_CONNECTOMES" "$PRIVATE_CONNECTOMES/desikan-report.json"
```

The verification operator enumerates all session pairs directly and checks
the point estimates. All six Desikan estimates agreed with zero observed
absolute difference. It shares the archive parser. It does not recompute the
bootstrap intervals. These data are processed connectomes, so the comparison
does not qualify [raw MRI realignment](FMRI-REALIGNMENT.md).

New aggregate calculations from [Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
