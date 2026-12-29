# Diffusion on group functional networks

## Scope and inputs

These educational simulations ask how much a random walk from the same named region differs between two group maps. We previously saw the original maps, the [group alignment analysis](ATLAS-ALIGNMENT-PROTOCOL.md) and the [failure of individual prediction](CONNECTOME-RESULTS.md). We specify these new descriptive summaries before computing them. Neither graph measures directed axonal traffic. Model time has no units. Nothing here estimates neural stimulation, responses of a person or the course of an illness.

Use the exact Desikan (68 parcels) and Destrieux (148 parcels) full-duration maps in `web/lib/connectome-evidence.mjs` from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103), CC BY 4.0, [paper](https://doi.org/10.1016/j.neuroimage.2021.117864). These are rounded, equal-center, group means from the same 121 sessions in 72 people at four centers. Reuse the [atlas pins, labels and ordering](ATLAS-ALIGNMENT-PROTOCOL.md). Changes include clipping, degree normalization, diffusion and aggregation. The two parcellations provide a sensitivity check on the same data.

## Model

For each modality (alpha EEG and fMRI), unfold the row-major upper triangle symmetrically. Set each weight to the larger of zero and its original value. Use zero diagonal. Count positive undirected edges. Report any nonpositive degree and stop on either graph if found. This deliberately discards the signs and magnitudes of negative values and assumes a positive association can act like a coupling. Degree normalization removes absolute strength.

Let D be the diagonal of weighted degrees and P = W D⁻¹. For an initial unit at parcel i the column distribution is exp(t(P − I)) eᵢ at t = 0, 0.25, 1, 4 and 16. The waiting time has mean one and the expected number of jumps is t. Self mass includes returns. Compute all sources in binary64 by summing exp(−t) tᵏ Pᵏ / k! from k = 0 through 96 inclusive with no final renormalization. Keep each modality separate. Reject any negative, nonfinite or nonconserving result (mass tolerance 1e−10). The upper tail is bounded by the first omitted Poisson term times 1/(1 − t/98).

## Comparisons

At each time, report the mean self mass over equally weighted starting parcels per modality. For positive time, remove the starting parcel from each column and divide by the remaining mass (must be positive). Take half the sum of the absolute differences between those two conditional distributions for each source, then the arithmetic mean over sources. This quantity is undefined at zero. The primary descriptive comparison is this mean total variation distance at t = 1 in Desikan. Report the remaining times and Destrieux separately. Zero means the conditional distributions match, one means disjoint support. Equal weighting describes parcels, without implying equal size or comparability between parcellations.

For each atlas compare the t = 1 result with 999 shuffles of named EEG parcels. Use the [alignment protocol sampler](ATLAS-ALIGNMENT-PROTOCOL.md) with seed 76091 in Desikan and 76093 in Destrieux. Draw an order of homologous pairs once per shuffle. Permute both endpoints and both hemispheres together before comparing to the original fMRI distributions. At target j, source i use EEG[order[j],order[i]]. Report linear empirical quantiles at 0.025, 0.50 and 0.975 (index p × 998). This reference changes spatial relationships. It provides neither sampling uncertainty nor a significance test.

## Independent verification

Before reporting results, compare every entry against a separate NumPy eigensolution using the symmetric normalized matrix S = D⁻¹ᐟ² W D⁻¹ᐟ² and exp(t(P − I)) = D¹ᐟ² exp(t(S − I)) D⁻¹ᐟ². Check all summaries and all shuffle distances by a separately implemented sampler. Require absolute error at most 1e−10. Verify a two-node closed form, a nonuniform-degree example, semigroup consistency, tied destinations, invalid inputs and isolated nodes. If a check fails, record the failure and resolve it before making claims. Report only aggregate outputs and computation provenance. The illustrative model cannot validate any biological dynamics.
