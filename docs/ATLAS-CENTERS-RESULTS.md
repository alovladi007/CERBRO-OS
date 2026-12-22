# Group map agreement across acquisition centers

We followed the [prespecified analysis](ATLAS-CENTERS-PLAN.md) at
`2c8c24d`. For the primary Desikan full maps, the mean adjusted
correlation was **0.3516 across different centers** and **0.3522 within
the same center**. Similarities persist when the two group averages use
disjoint participants under the published assignments. This is a
descriptive comparison of four centers. It does not imply equivalence.

| Atlas and duration | Adjustment | Same center mean | Different center mean | Different center range | Range of means after omission |
| --- | --- | ---: | ---: | --- | --- |
| Desikan full | None | 0.3382 | 0.3399 | 0.2525–0.3763 | 0.3308–0.3548 |
| Desikan full | Endpoints and classes | 0.3522 | 0.3516 | 0.2815–0.4020 | 0.3408–0.3603 |
| Desikan 5 min | None | 0.3318 | 0.3351 | 0.2711–0.3847 | 0.3274–0.3458 |
| Desikan 5 min | Endpoints and classes | 0.3387 | 0.3367 | 0.2828–0.4071 | 0.3296–0.3442 |
| Destrieux full | None | 0.2709 | 0.2769 | 0.2303–0.3363 | 0.2689–0.2868 |
| Destrieux full | Endpoints and classes | 0.3250 | 0.3241 | 0.2736–0.3757 | 0.3032–0.3342 |
| Destrieux 5 min | None | 0.2631 | 0.2702 | 0.2280–0.3153 | 0.2609–0.2852 |
| Destrieux 5 min | Endpoints and classes | 0.3074 | 0.3077 | 0.2675–0.3638 | 0.2936–0.3217 |

Each row uses four same-center and twelve ordered different-center
comparisons. Omitting one center removes its row and column and leaves
six different-center comparisons. The held-center comparison below
instead constructs a map by averaging the other three centers equally,
before projection and normalization.

| Held center | People | Held EEG vs remaining fMRI | Held fMRI vs remaining EEG |
| --- | ---: | ---: | ---: |
| 64 channels, 1.5 T | 16 | 0.4164 | 0.3873 |
| 64 channels, 3 T | 26 | 0.3784 | 0.4053 |
| 64 channels, 7 T | 9 | 0.3258 | 0.4146 |
| 256 channels, 3 T | 21 | 0.4346 | 0.3490 |

The held-center table uses adjusted Desikan full maps. Select the atlas,
duration and adjustment in the alignment view for all comparisons.

## Reproduction

Run `python scripts/atlas_centers.py "$CONNECTOMES"` with the pinned
environment, Node and the five original verified private archives.
The reader processes one center at a time, enforces the frozen study
hashes, verifies identical participant sets across all four conditions
and counts 121 full sessions and 72 short sessions per atlas. Equal
center weighting reconstructs all 26,312 published full-duration values
to seven decimal places, including both modalities and label orders.

Python solves the redundant linear design by SVD. A separate JavaScript
implementation computes the analytic projection and all correlations.
The two methods agree within 1e-11 on the normalized vectors, 128 ordered
correlations, 64 held-center comparisons and omission summaries. Only
aggregate correlations and their summaries are released.

## Limits

The comparisons reuse center means. The four conditions reuse participants.
Anatomical separation, parcel area and spatial autocorrelation remain
uncontrolled. Session aggregation changes between durations. No edge-based
interval, spatial significance, mechanism or individual prediction follows.
The [individual prediction experiment](CONNECTOME-RESULTS.md) still found
higher error than using the training average.

Adapted from Wirsich et al. (2020), [Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
[NeuroImage article](https://doi.org/10.1016/j.neuroimage.2021.117864).
