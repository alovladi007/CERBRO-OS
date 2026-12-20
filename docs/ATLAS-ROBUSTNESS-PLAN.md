# Exploratory plan for class-specific EEG and fMRI maps

This follow-up starts from the [published map analysis](ATLAS-ALIGNMENT-RESULTS.md).
The initial whole-map correlations, omission ranges, pair shuffles and class
averages are known. Fix the following additional comparisons before inspecting
their values. These are descriptive checks on the same rounded maps. There is
no independent cohort or new hypothesis test.

## Question

Is the across-modality relation concentrated in one class of connections or
in a few extreme values? Which aspects are shared by mirrored edges and
which are specific to a side?

## Data and estimands

Use the two full-duration maps and exact input commitments of the
[original protocol](ATLAS-ALIGNMENT-PROTOCOL.md) on 72 people. Keep corresponding
left and right regions aligned. Desikan is the first analysis, Destrieux a
sensitivity analysis on the same participants. Use each unordered edge once.

1. Split the data into left–left, right–right and nonmatching left–right
   blocks. Matching left–right connections are excluded throughout. They
   contain just one edge per endpoint, so endpoint effects can explain every
   observation in that block. Do not interpret a saturated fit as zero
   correlation.
2. For each block and modality separately, subtract an intercept and additive
   region effects by unweighted least squares. For a within-hemisphere block
   each edge has two endpoints in the same set. For a cross-hemisphere block
   the endpoints come from distinct sets. Give a region separate effects in
   each block. Check projected values against an independent design matrix
   solve. Calculate unadjusted and residual Pearson correlations in each
   block. Take the arithmetic mean of the three residual correlations to
   weight the three classes equally. This is a descriptive summary, with
   no assumption of independent effects.
3. Repeat step 2 after clipping each modality separately within each block
   to its 2.5th and 97.5th percentiles, using linear interpolation between
   ordered values. Also repeat after replacing values with their one-based
   within-block ranks using average ranks for ties. Transform before
   projecting in both cases. Report all results in the same order. Never
   select a transformation based on an outcome.
4. On the untransformed residuals only, match each left–left edge (i,j)
   with the corresponding right–right edge (i,j). For the cross-hemisphere
   block match left i to right j with left j to right i. For each class of
   matched edges retain i less than j in the original label order. Report
   correlations of sums and differences separately. Use the cosine of
   the difference vectors without subtracting a new mean, because jointly
   reversing the arbitrary sign of a single cross-hemisphere pair must not
   change the statistic. Use the same normalized dot product for sums.
   Report each modality's fraction of squared residual norm in the difference
   component as sum of squared differences divided by the sum of squared
   differences plus squared sums. Return an undefined similarity when either
   component has negligible norm. Verify the decomposition identity.

## Interpretation limits

Endpoint adjustment cannot preserve, estimate or remove anatomical distance
effects. No surface geometry, parcel areas, independent maps or subject-level
matrices are available in these summaries. Neither bilateral symmetry nor a
permutation of labels is a spatial null model. No spatial significance, subject
prediction, asymmetry diagnosis or inference about a population is warranted.
Do not use independent-edge confidence intervals or treat the two atlases as
independent studies. The existing held-center error comparison remains the
relevant check on person-level prediction.

Adapted from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
