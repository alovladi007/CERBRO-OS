# Does slice timing change measured temporal stability in one water phantom?

## Study boundary

Freeze this follow-up before calculating the new endpoints. We know
the [earlier results](EPI-WATER-PHANTOM-RESULTS.md), including the
reduction in successive-frame differences after interpolation. That
work also compared sector correlations and timing orders. This study
asks a different question. How much does detrended temporal variance
change within voxels, and what change would the interpolation alone
predict for temporally independent noise?

**This is the same single scanner acquisition, with no participants
and no new observations.** The analysis is descriptive. Do not add it
to an acquisition count, infer a scanner improvement or choose a timing
order by its measured stability. Do not treat voxels, slices or time
windows as independent replications. There is no inferential test,
population interval, biological signal or estimate of clinical performance.

## Pinned source and method

Reuse only the five cached objects from the [original plan](EPI-WATER-PHANTOM-PLAN.md),
already analyzed in [revision f049735](https://github.com/alovladi007/CERBRO-OS/tree/f049735a71247420f338fe5bb640c236fe10ef38).
Use [OpenNeuro ds000172 v1.0.1](https://openneuro.org/datasets/ds000172/versions/1.0.1)
at Git revision `db43ca0eb71060163c98c24d98f3f65c6145664d`.
Use only the 5 mm phantom EPI file, matching metadata and release
statements. Verify the original lengths, metadata hashes, Git annex MD5
and image SHA-256
`d22a5460c5344baaf347cbbafa47f9c3399d8a5230570dd50ace6ec19790d0b3`.
Keep this source in the owner-only private cache outside the checkout.
No network, new acquisition, other release data, reused image outputs
or substitutions. Publish only methods, provenance and aggregate checks.
Use a single numerical thread, below 350 MiB resident memory and 8 MiB
additional persistent storage.

Retain the original [PDDL 1.0 release statement](https://github.com/OpenNeuroDatasets/ds000172/blob/db43ca0eb71060163c98c24d98f3f65c6145664d/README).
Credit Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH,
[PLOS ONE 2016](https://doi.org/10.1371/journal.pone.0148393),
OpenfMRI and NSF grant OCI-1131441 (R. Poldrack, PI).

Require the following SHA-256 values before processing.

| File | Digest |
| --- | --- |
| docs/EPI-WATER-PHANTOM-PLAN.md | `88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881` |
| docs/EPI-WATER-PHANTOM-RESULTS.json | `6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193` |
| scripts/epi_water_source.py | `bed17e3a71e1b66c08a1621137bba96d173f21c5940884d962c8bc6a5ca6343f` |
| scripts/epi_water_phantom.py | `9dc0849fdb8634f969548f9c647df7ac12b1d634b65d98834329d2a985d3fd22` |
| scripts/fmri_slice_timing.py | `7ab93e352678a8df38131c526b5e06955947ad225fbe2d58e40fae7e5e76d6b4` |
| scripts/fmri_motion_qc.py | `7461a8d972d2b9eed55f2a6652dc70f1c85c3367e6e8046b71b1315b9a47e63f` |
| scripts/fmri_realign.py | `558d96342a6b46d086dfebc38c6e5d670710f41c7bfc0ce02fa6a53945fa9b71` |
| scripts/fmri_run.py | `9468ce335cc9e96da0b4240bbc391ee35b114e7038f8c7d85cf1211d5c0afc16` |
| scripts/physionet_fetch.py | `ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee` |

## Fixed support

* Verify the previously reported 3 T image, 64 × 64 × 24 × 150,
  TR 3 seconds, 5 mm isotropic spacing and signed unscaled integer
  measurements. Require agreement with the previous header and mask
  checks. Regenerate the eroded measurement mask from reference frame 4,
  zero-based, by the [original rule](EPI-WATER-PHANTOM-PLAN.md).
  Require all 13,575 measurement voxels and the same sector counts.
* Retain strict rejection of the missing `SliceEncodingDirection`.
  Require the 24 verified offsets and unique matching third axis.
  Supply increasing stored index `k` only in memory under the
  [BIDS 1.2.0 convention](https://bids-specification.readthedocs.io/en/v1.2.0/04-modality-specific-files/01-magnetic-resonance-imaging-data.html).
  Use the unchanged [four-point operator](FMRI-SLICE-TIMING.md)
  and a 1.5-second target. The actual scanner order remains unverified.
* Discard the first four frames. Keep a target only if every contributing
  sample for every slice is inside the run and survives the discard.
  Require exactly the 142 common targets at indices 6 through 147.
  The native control uses these same stored frames. The timed branch
  uses these same target indices after interpolation. No realignment,
  spatial resampling, smoothing, motion terms or outcome-based censoring.
  Reproduce both earlier native mean DVARS values for increasing order
  over the same 141 adjacent pairs before interpreting new measurements.

## Primary measurement

Use an intercept, original frame index and squared frame index for
a separate least-squares quadratic trend in each voxel and branch.
Center and rescale time for numerical stability without closing gaps.
For a window of m retained frames let P be the orthogonal residual
projector, with rank d = m − 3. Compute each voxel's detrended variance
as the sum of squared residuals divided by d. Denote the native and
timed estimates by V and W. Use each fixed measurement voxel once.

The primary result is **100 × (sum W / sum V − 1)** over the full
142-target window. Negative values indicate less measured variability
after timing. Also report the pooled standard deviations obtained by
taking the square root of each branch's mean variance, and the two
medians across voxels of mean signal divided by detrended standard
deviation. For this ratio use the same branch's unadjusted temporal
mean and detrended standard deviation. Report the median paired
percentage change in that ratio. Require positive finite means and
variances in every selected voxel. Never drop an inconvenient voxel.

## Interpolation calibration

For each occupied slice s, construct H from original source samples to
the m selected interpolation targets. Use the existing kernel and
original indices. Define the target covariance under independent
unit-variance source noise by B = (P H)(P H)ᵀ. The exact variance gain
under this model is g = trace(B) / d. A native target selector gives
g = 1. This comparison accounts for sharing interpolation inputs and
the degrees lost to detrending. Squaring kernel coefficients alone
would omit the projection.

Report the modeled change in pooled variance as
**100 × (sum g V / sum V − 1)** using the corresponding slice for
each voxel. This is a plug-in reference, weighting slices by observed
native residual sums of squares to allow different noise scales.
It is not the expectation of a random ratio. Report observed minus
modeled change in percentage points and the range of gains over
occupied slices. Report the range of trace(B)² / trace(B²) over the
same slices. This last quantity matches the first two moments of a
scaled chi-square model for residual energy under independent Gaussian
input noise. It describes sampling redundancy under the model only.

Temporal autocorrelation, nonquadratic drift, spatial dependence,
frame 4 mask selection and finite-sample variability can change the
observed result. Even perfect agreement cannot show that measured
fluctuations are white or that timing improved the acquisition.

## Descriptive checks and stopping rules

Repeat the calculation separately on the first and last 71 targets,
refitting the trend in each window. Use the original full-run
interpolation support on each side of that split. The windows can
share source samples. Also split the full-window measurement voxels
by absolute shift in TR units into [0, 1/6), [1/6, 1/3) and [1/3, 1/2].
Report slice and voxel counts in every group. Keep an empty group
unavailable. These checks are descriptive and cannot replace the primary
comparison. No other timing choices or sample selection.

1. Solve interpolation weights independently with monomial constraints.
   Compare every timed measurement to a direct matrix application to
   the original samples. Require agreement within 1e−7 intensity units
   and exact agreement for every native control. Check both previously
   recorded mean DVARS values to within 1e−7.
2. Compare projected residuals with a separate least-squares fit for
   every voxel, window and branch, within 1e−7 intensity units.
   Independently verify each gain and moment ratio from the singular
   values of the detrended interpolation matrix, within 1e−8.
3. On the same targets repeat the all-voxel full-window calculation
   with identity weights at every slice. Require no observed change
   within 1e−8 percentage points, gain 1 within 1e−10 and the moment
   ratio equal to d within 1e−8. Check support gaps, polynomial drift
   and the finite noise model on generated inputs without treating
   these as additional scanner observations.

Stop on an incompatible source, ambiguous metadata, unsupported frame,
invalid measurement or failed numerical check. Preserve any failed stage
and report unavailable endpoints without silently changing inputs or
limits. Record versions and method digests. No voxelwise maps, original
signals, masks or individual time samples may be exported.
