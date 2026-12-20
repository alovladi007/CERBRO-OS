# Agreement within and across hemispheres

The adjusted correlations remained positive in all three connection groups
in both atlases after limiting extreme values or using ranks. The mirrored
connections shared a pattern across EEG and fMRI. Their left-right
differences had cosine similarities close to zero. This description applies
to the two published group maps only.

The [plan](ATLAS-ROBUSTNESS-PLAN.md) was fixed in commit
`bb187aace06bbe9f6f3ca19175ce7ddf571032de` after the original analysis
and before computing this set of comparisons.

## Correlations after separate adjustments

| Atlas | Transformation | Within left | Within right | Across, nonmatching | Equal-weight mean |
| --- | --- | ---: | ---: | ---: | ---: |
| Desikan | Original | 0.5021 | 0.4935 | 0.4172 | 0.4710 |
| Desikan | Clipped | 0.4911 | 0.4911 | 0.3978 | 0.4600 |
| Desikan | Ranks | 0.4383 | 0.4462 | 0.3264 | 0.4037 |
| Destrieux | Original | 0.4854 | 0.4878 | 0.3521 | 0.4418 |
| Destrieux | Clipped | 0.4813 | 0.4832 | 0.3456 | 0.4367 |
| Destrieux | Ranks | 0.4108 | 0.4134 | 0.2837 | 0.3693 |

Each Desikan hemisphere contributes 561 connections. There are 1,122
nonmatching cross-hemisphere connections and 34 excluded matching links.
The corresponding Destrieux counts are 2,701, 5,402 and 74. The last column
weights each of the three correlations equally. Each class receives its own
adjustment, so the last column has a different interpretation from the
[single correlation across the entire map](ATLAS-ALIGNMENT-RESULTS.md).

## Mirrored connections

| Atlas | Paired connections | Shared cosine | Difference cosine | EEG difference share | fMRI difference share |
| --- | --- | ---: | ---: | ---: | ---: |
| Desikan | Within | 0.5139 | −0.0040 | 4.26% | 1.95% |
| Desikan | Across | 0.4405 | −0.0426 | 6.24% | 3.39% |
| Destrieux | Within | 0.5020 | 0.0118 | 3.16% | 3.10% |
| Destrieux | Across | 0.3696 | 0.0011 | 4.93% | 4.53% |

For adjusted mirror values x and y, the squared sum plus the squared
difference equals twice the sum of their squares. The fraction in the
difference component is small here. This makes the direction of that
component potentially sensitive to noise. A near-zero similarity cannot
establish that individual brains are symmetric. Matching links are excluded
because their block has only one observation per endpoint.

## Independent verification

Open **Research laboratories → Group map alignment**. Switch between
atlases and use **How to compare connections**. Each atlas selection
verifies the pinned summary and recomputes all three transformations before
enabling the aggregate export. The mirror table always uses the original
values followed by the class-specific adjustment.

```sh
node scripts/atlas-robustness.mjs
OPENBLAS_NUM_THREADS=1 python scripts/verify_atlas_robustness.py
node --test tests/atlas-robustness.test.mjs
```

The browser calculation uses incident sums. For m regions per side and
centered edge values, a within-side endpoint effect equals its incident sum
divided by m−2. For nonmatching cross-side edges, the row and column effects
at a pair of corresponding regions solve a two-by-two system with diagonals
m−1 and off-diagonals −1. The Python check instead constructs a matrix of
indicator variables and uses least squares. It also computes ranks and
quantiles independently and matches every adjusted value, correlation and
mirror statistic. This covers 13,464 Desikan and 64,824 Destrieux residual
values across both modalities and all transformations.

No anatomical distances or independent subjects enter this comparison.
The same 72 people contribute to both atlases. No spatial null distribution
or population uncertainty is estimated. The held-center prediction result
remains unfavorable. A shared group pattern does not establish that EEG
can predict an individual's fMRI connectivity.

Derived from Wirsich et al. (2020), [Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
