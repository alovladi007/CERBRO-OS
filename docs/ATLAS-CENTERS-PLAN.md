# Map agreement across disjoint centers

The [prior alignment](ATLAS-ALIGNMENT-RESULTS.md) used both modalities
from the same participants. The [robustness checks](ATLAS-ROBUSTNESS.md)
used two atlases, alternative scales and mirrored edges. This follow-up
asks whether averaging EEG and fMRI over different acquisition centers
still produces similar patterns. Existing pooled results and the negative
[person-level prediction comparison](CONNECTOME-RESULTS.md) are known.
Fix this plan before processing center-specific agreement.

## Inputs

Use the five original public archives verified by the existing
[manifest](../scripts/connectome.lock.json). Require the original four
acquisition groups, 72 participants and all expected session counts for
each atlas and duration. Reuse the ordered upper triangle, alpha imaginary
coherency, fMRI and within-person averaging of the original study. Average
people equally within each center. Reconstruct both published full-duration
equal-center maps to their original precision before release.

## Comparisons

1. The primary descriptive comparison uses Desikan and the full duration.
   Repeat for Destrieux and for the supplied five-minute data in each atlas.
   Do not pool the four analyses. Use group means at full numeric precision.
2. Calculate the 16 ordered correlations between a center's EEG mean and a
   center's fMRI mean. Keep the four same-center and twelve different-center
   comparisons distinct. Show their means and ranges. Repeat after projecting
   out additive endpoint and four connection-class effects from each vector,
   as in the [original protocol](ATLAS-ALIGNMENT-PROTOCOL.md). Require an
   independent numerical check of all projections and correlations.
3. For each held center, compare its EEG map with the equal-center mean fMRI
   map of the other three, and separately its fMRI map with the mean EEG map
   of the other three. Average maps before normalizing. Report all four
   results in each direction. No participant appears in both maps of these
   comparisons under the published center assignments. Do not learn any
   weights or select regions or bands using these comparisons.
4. For the different-center mean, omit each center as both a source and a
   target and recompute from the six surviving ordered comparisons. Report
   the minimum and maximum. Keep acquisition-center summaries only. No
   individual map, prediction, name or fitted parameter may leave the
   private computation.

## Limits

Center maps are reused across comparisons. The 12 off-diagonal values
share maps and cannot be treated as independent observations. The atlases
and durations cover the same people. Site, equipment and population
differences may all contribute. Endpoint adjustment and using different
people leave anatomical distance, parcel size and spatial autocorrelation
uncontrolled. No spatial null, independent-edge confidence interval,
significance test, mechanism, individual identification or individual
prediction claim follows from this analysis. The four shorter series use
the supplied session selection. The analysis cannot isolate scan duration
from differences in session aggregation.

Adapted from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See
[the original study](CONNECTOME-RESULTS.md) for publication credit.
