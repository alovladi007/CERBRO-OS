# Does a person’s EEG graph resemble their fMRI graph more than a peer’s?

Freeze the comparisons before computing any per-person diffusion results. Earlier [group maps](CIRCUIT-DIFFUSION-RESULTS.md) had slightly better alignment with the original parcel names than after relabeling. The [prediction study](CONNECTOME-CONTRASTS-RESULTS.md) and [calibration check](CONNECTOME-CALIBRATION-RESULTS.md) already used these people. This exploratory experiment asks about the similarity of two mathematical models on simultaneous recordings. It does not test identification, prognosis, future sessions, physical neural transmission or response to stimulation.

## Which measurements enter

Use only the scrubbed full-duration Desikan estimates in the 33,881,215-byte release archive with SHA-256 `b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346` from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103), CC BY 4.0, [paper](https://doi.org/10.1016/j.neuroimage.2021.117864). Reuse the checked loader in `scripts/connectome_calibration.py`, SHA-256 `a8bfeb095a26a55796cd503dbe5e41ccb2087c76d697f7a8ef2dbfc20bbfe782`, with all its dependency pins and independent session comparison. Verify input digests before and after. Require 72 people and 121 paired sessions, with 16, 26, 9 and 21 people in the four acquisition groups in published order. Average available sessions within person before graph construction. Use the alpha band from the cohi EEG estimates and the corresponding fMRI estimates. Use all 2,278 undirected edges and the same row-major upper-triangle convention as the existing 68-region simulator.

## Fixed model and controls

Set the diagonal and negative edge weights to zero. Record the number of isolated parcels by modality across all 72 graphs. Normalize each nonzero column by its degree. An isolated parcel retains all its mass. As in the original simulator, evolve one unit from each source using exp(t(P − I)) with P the column-normalized transition matrix. Time is dimensionless. Use the full probability columns including return to the source, so a source with no outgoing edges has a defined result. Compute all kernels with the Poisson series through order 96 and independently with a symmetric eigensolution on the active subgraph, treating isolated parcels as absorbing. Require finite nonnegative series entries, mass conservation and agreement to absolute tolerance 1e−10. Include a time-zero identity check.

For two graphs take half the sum of absolute differences between probability vectors and average across the 68 starting parcels. The result is in [0, 1]. Compare each person's fMRI kernel with three references inside their own acquisition group.

1. Use the same person's EEG kernel.
2. Compute the distance to each other person's EEG kernel, then take their mean. This is the exact expected distance after a uniform choice of a different person.
3. Average the fMRI kernels of all other people first, then compute the distance to that template. This reference is a descriptive comparison with peer fMRI. It has access to a different modality and benefits from averaging.

Never include the target's fMRI in their own peer template. Include every target in each comparison. Report the matched count and the number of ordered mismatches. The latter are dependent. Verify the pairwise distances and leave-one-out template calculation independently, including explicit exclusion for at least one target per group. Do not publish matches, identifiers, individual values, matrices or ranks.

## Endpoints

Average over targets within group and give all four groups equal weight. The primary effect at time 1 is the mean mismatched EEG distance minus the mean paired EEG distance. A positive value favors pairing. The secondary effect at time 1 is the mean peer fMRI template distance minus the mean paired EEG distance. A positive value favors using the person's own EEG. Express both in distance units. Also give all three means and both differences for individual groups and equal-person weighting. Report model times 0.25, 4 and 16 as sensitivity checks. Do not select a time after examining results.

For both equal-group time-1 effects, delete one person at a time, removing them as a target and as a donor in both reference pools. Rebuild the peer comparisons and keep the four group weights fixed. For each group of size n, center its n overall deletion estimates at their own mean. Multiply the sum of their squared deviations by (n − 1)/n. Sum these four contributions, take the square root and report the full estimate plus or minus 1.959963984540054 standard errors. These approximate intervals are conditional on the four acquisition groups and on the processed graphs. They are not corrected for multiple testing or for prior use of the data.

Treat a primary interval spanning zero as inconclusive. Keep the secondary endpoint separate regardless of the first result. Even strong evidence of a pairing effect would not by itself show improvement over a peer fMRI template. Require two byte-identical process outputs and all data, numerical and generated-control checks before publication. Stop on a discrepancy. No new downloads or additional cohorts enter this comparison.
