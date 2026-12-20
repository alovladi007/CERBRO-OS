# Group EEG and fMRI map alignment

This exploratory plan follows the [negative individual prediction result](CONNECTOME-RESULTS.md). We have already seen the aggregate maps and performance summaries. The analysis asks whether **group-average alpha EEG and fMRI connections line up by named cortical region** after removing additive effects of each endpoint and broad classes of connections. A positive group result would give no evidence that a person's fMRI can be predicted from their EEG.

## Frozen inputs

Use the two full-duration, equal-center group means in `web/lib/connectome-evidence.mjs` from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103) under CC BY 4.0. These are processed and rounded summary maps over the same 72 participants in four acquisition cohorts. No individual matrices enter the analysis. Each edge appears once in row-major upper triangle order without the diagonal. Pair left and right regions by exact label suffix and require 34 or 74 unique pairs, respectively.

| Study | Edges | SHA-256 of UTF-8 JSON.stringify(atlas) |
| --- | ---: | --- |
| Desikan full | 2,278 | ed282f3c45ea8ccf43de8b9a5ad1ea9dcc6b7990788e45938dc95726755eee03 |
| Destrieux full | 10,878 | 9a06383b333e70f1328a38a96fa71d3c9d6b229b649e48cc8a08bd5f1a2f578c |

## Estimands

1. For each atlas compute Pearson correlation over paired edges of the two original maps. Retain the class-specific means and counts as descriptive quantities.
2. Separate left–left, right–right, left–right homologue and other left–right connections. For each modality regress edge value on the four class indicators and additive endpoint indicators. Use unweighted least squares with no separate intercept. Redundant coefficients are immaterial because the projection is unique. The primary statistic is Pearson correlation of the two residual vectors in Desikan. Report the same statistic in Destrieux as a sensitivity analysis. Cross-check the projection against an independent least-squares implementation.
3. For sensitivity to regional influence, omit each homologous pair of nodes and all incident edges in turn. Recompute both projections and both correlations after every omission. Report the range, not a confidence interval. No individual edge tests.

## Reference distribution

Shuffle the regional identities of the EEG map, applying the same permutation to both hemispheres and both endpoints. Hold the fMRI map fixed. This preserves each network's edge values, degree structure up to relabeling, hemispheres, homologues and all four connection classes. The nuisance space is invariant under these permutations, so permuting projected residuals is equivalent to refitting them. For both original and adjusted maps, record the null mean, population standard deviation, central 95% empirical range using linear quantiles, number of absolute correlations at least the observed absolute correlation (within 1e-12), and the plus-one two-sided tail fraction. The raw map has a nonzero null mean if its class effects align. Its absolute tail is descriptive.

Use 999,999 independent pseudorandom shuffles per atlas. At every iteration start at the identity and use descending Fisher–Yates. Use xorshift32 with shifts 13 left, 17 unsigned right, 5 left and unsigned 32-bit truncation after each XOR. Initial state is 42317 for Desikan and 42319 for Destrieux. For bound b, subtract one from each nonzero uint32 output and reject values at least floor(4294967295 / b) times b before taking the remainder modulo b. Record the first 9,999 draws separately for a bounded in-browser replay. Use double precision. Do not stop early based on a tail count.

This reference distribution assumes exchangeability of region labels subject to the pairing restriction. Physical distances, regional sizes and spatial autocorrelation are not preserved. The resulting tails are conditional diagnostics for these maps, not population significance levels. No independent replication, causal inference, biomarker or clinical claim follows. The two atlases share participants. No new data acquisition, participant-level validation or training is implied.
