# Can realignment recover known subvoxel movements of a water phantom?

## Question and boundary

Publish this plan before generating or fitting any challenge image. The
[original processing results](EPI-WATER-PHANTOM-RESULTS.md) and
[temporal stability results](EPI-STABILITY-RESULTS.md) are known. High
fitted correlations in that acquisition have no measured motion reference.
A [separate three-frame check](../scripts/verify_fmri_realign.py) used
whole-voxel translations on a different scanner fixture.

Here the reference intensity pattern is measured. **All movements are
digital.** For how many of 24 fixed nonzero commands does the existing
six-parameter fit reduce geometric root mean square (RMS) error compared
with leaving the frame unmoved? Retain refused fits in the denominator.
The zero-command sham is a required control outside that denominator.

This experiment reuses one image from the same single acquisition. It
adds no recordings or participants. The cases share the same image and
masks. Report descriptive counts without sampling intervals, significance
tests or device acceptance claims. Rotation may be difficult to identify
in a nearly symmetric object. No physical movement, anatomical accuracy,
biological function or clinical suitability can be inferred.

## Pinned inputs

Use only the existing private cache of OpenNeuro
[ds000172 v1.0.1](https://openneuro.org/datasets/ds000172/versions/1.0.1)
at revision `db43ca0eb71060163c98c24d98f3f65c6145664d`. Preserve the
[PDDL 1.0 release statement](https://github.com/OpenNeuroDatasets/ds000172/blob/db43ca0eb71060163c98c24d98f3f65c6145664d/README).
Credit Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH,
[PLOS ONE 2016](https://doi.org/10.1371/journal.pone.0148393), OpenfMRI
and NSF grant OCI-1131441 (R. Poldrack, PI). Describe the digital
resampling and motion audit as additions to that release.

Require all five objects specified in the [original protocol](EPI-WATER-PHANTOM-PLAN.md).
Use the original offline reader. Check each byte count and SHA-256 against
both its pins and the original public aggregate. Require the 14,973,738-byte
5 mm BOLD image for phantom02, Git annex MD5
`c41caa1ba8c3ccb1ec5e23f24d86f44b` and SHA-256
`d22a5460c5344baaf347cbbafa47f9c3399d8a5230570dd50ace6ec19790d0b3`.
Use the README, dataset description and two matching sidecars. No network,
human folder, alternate run, new acquisition or previous derivative may
supply observations. Leave sources and existing methods unchanged.

| Frozen dependency | SHA-256 |
| --- | --- |
| docs/EPI-WATER-PHANTOM-PLAN.md | 88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881 |
| docs/EPI-WATER-PHANTOM-RESULTS.json | 6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193 |
| scripts/epi_water_source.py | bed17e3a71e1b66c08a1621137bba96d173f21c5940884d962c8bc6a5ca6343f |
| scripts/epi_water_phantom.py | 9dc0849fdb8634f969548f9c647df7ac12b1d634b65d98834329d2a985d3fd22 |
| scripts/fmri_motion_qc.py | 7461a8d972d2b9eed55f2a6652dc70f1c85c3367e6e8046b71b1315b9a47e63f |
| scripts/fmri_realign.py | 558d96342a6b46d086dfebc38c6e5d670710f41c7bfc0ce02fa6a53945fa9b71 |
| scripts/fmri_slice_timing.py | 7ab93e352678a8df38131c526b5e06955947ad225fbe2d58e40fae7e5e76d6b4 |
| scripts/physionet_fetch.py | ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee |

Use CPython 3.12.16, NumPy 2.2.6, SciPy 1.15.3 and NiBabel 5.3.2.
Run offline with one numerical thread, one challenge pair at a time and
peak resident memory below 200,000,000 bytes. Keep the original cache
owner-only outside the checkout. Bound compressed reads. Never materialize
the full run in floating point or write temporary images.

## Fixed reference and masks

1. Verify gzip integrity, NIfTI-1 geometry, units, scaling, coded transforms
   and metadata with the frozen header checks. Require a 3 T image of
   64 × 64 × 24 × 150, 5 mm isotropic spacing, TR 3 seconds and unscaled
   signed 16-bit samples. Use only zero-based stored frame 4 on its native
   grid. No preprocessing, temporal filtering or nuisance regression.
   The unresolved slice direction is immaterial to this single volume.
2. Regenerate the masks once with `epi_water_phantom.masks`. Require
   threshold 846.5, a largest six-connected component of 17,375 voxels,
   17,204 fit voxels and all 13,575 eroded measurement voxels. Require
   the original eight sector counts in order (1,676, 1,786, 1,624, 1,708,
   1,691, 1,794, 1,608, 1,688). Measurement means all positive sector
   labels. Require this set to be a subset of the fit mask. Before
   fitting, hash each Boolean mask as zero/one uint8 bytes in C order
   with SHA-256. Verify both hashes after fitting. The earlier public
   aggregate supplies counts only. Record the new mask digests.
3. Give all measurement voxel centers equal weight for geometric
   evaluation. Never change this set in response to fit quality. It may
   include optimizer samples. The truth is a prescribed mapping independent
   of intensity agreement. Require the known map to put every measurement
   center in the moving field in every case.

## Challenges in physical space

Use RAS+ millimeters and column vectors. Let A map native voxel indices
to physical space, and c be A applied to (shape − 1)/2, the geometric
image center. Define the **reference-to-moving** map
T(x) = c + R(x − c) + d. Positive translation moves the pattern toward
the positive world axis. Use right-handed rotations in radians about
fixed world axes and R = Rz Ry Rx in this matrix multiplication order.
T is the target for the fitted sampling map.

Run the sham first. Then use the Cartesian product of six components
in order (translation X, Y, Z, rotation X, Y, Z), two levels in
ascending order and two signs in order (negative, positive). Only one
component differs from zero. Never chain commands, change amplitudes,
initialize at the answer or reuse a preceding fit.

| Component | Low magnitude | High magnitude | Cases |
| --- | ---: | ---: | ---: |
| Translation along one world axis | 0.25 mm | 1.00 mm | 12 |
| Rotation about one world axis through c | 0.005 rad | 0.020 rad | 12 |

Generate each moving volume afresh from frame 4 in binary64. At output
voxel v sample the native reference at A⁻¹ T⁻¹ A v. Use trilinear
interpolation. A point outside the closed native index box has value
zero, with no reflection, wrapping or partial edge extrapolation. Snap
a coordinate to the nearest integer only when within 10⁻⁸ index units.
Preserve floating intensities. Use explicit axis matrices to generate
the challenge without calling the fitter's coordinate or interpolation
helpers.

For each command build a two-frame floating NIfTI in memory, reference
first and challenge second, with the original spatial geometry and TR.
Pass the fixed fit mask and local reference index 0 to the unmodified
[realignment](FMRI-REALIGNMENT.md) function `fmri_realign.estimate_motion`.
Use the previous search bounds of 6 mm and 0.10 rad per axis and minimum
fitted correlation 0.90. Preserve both stages, the 2,048 deterministic
samples and cubic interpolation. The fitter receives no command label.
The pair has no dummy scans or time-series interpretation.

## Scoring and refusals

* At each measurement point x compute the squared Euclidean distance of
  T(x) from x and from the fitted map F(x). Average each over the fixed
  mask and take the square root to obtain baseline error B and fitted
  error E in mm. Report B, E and B − E. A success requires **B − E >
  10⁻⁷ mm**. Absolute differences at most 10⁻⁷ mm are ties. A larger
  deterioration is worse. The primary result is successes divided by 24.
  Ties, worse results and refusals never count as successes.
* A refusal by the unchanged fit's contrast, convergence, conditioning,
  field or correlation gates is a case result. Also refuse a fitted map
  if any measurement center leaves the field under the fitter's own
  10⁻⁷ index tolerance. Retain the reason category, B and commanded
  displacement. Leave fitted quantities unavailable. Never substitute
  a smaller mask. If all 24 fits are refused, report zero successes
  out of 24, the reasons and unavailable fitted summaries. Invalid
  inputs and unexpected exceptions stop the full study.
* For each accepted case report initial and final correlations, the
  signed estimate of the commanded component in its original units
  and the weighted absolute sum of the other five components in mm.
  Weight translations by one and angles by 50 mm/rad. Use the original
  `fmri_motion_qc.displacement` between zero and the fit with a 50 mm
  radius. Truth framewise displacement (FD) is 0.25 mm at the low level
  and 1 mm at the high level for both command types. Mark only FD strictly
  greater than 0.5 mm as above threshold. Equality is below or at the
  limit. Count correct, incorrect and unavailable decisions at each level.
  This fixed FD convention differs from geometric RMS error.
* Report improved, tied, worse and refused counts overall and by command
  type and level (six cases per cell). For each sign pair with two accepted
  fits report the absolute sum of the signed commanded-component estimates
  as a sign-symmetry discrepancy. Otherwise report it unavailable. There
  are 12 sign pairs. Never reclassify a primary result from a secondary
  measurement.

## Mandatory checks and release

1. Exercise generated asymmetric volumes with known signs, nonidentity
   voxel axes and anisotropic spacing. Include an integer shift checked
   by direct finite-support indexing. Test ties, field loss, both FD
   threshold sides and equality, refused fits, the all-refused summary
   and sham failure.
2. Independently verify the inverse coordinates with a second rotation
   construction and direct physical point operations. Require maximum
   disagreement below 10⁻⁷ index units. For every case including the
   sham, compare all generated samples with an independent eight-corner
   trilinear calculation within 10⁻⁶ intensity units. Check every
   measurement point for forward/inverse consistency within 10⁻⁷ mm.
   Independently reconstruct the fitted map from explicit axis rotations
   and compare with the frozen operator's pull evaluated in physical
   space within 10⁻⁷ mm.
3. Check both RMS values by a second calculation using the centroid and
   covariance of the evaluation points and the affine difference between
   maps. Require absolute agreement within 10⁻⁷ mm. Check B independently
   against the translation magnitude or, for a rotation by angle a,
   twice |sin(a/2)| times the RMS perpendicular distance from the axis.
   Verify FD against the direct weighted sum within 10⁻¹⁰ mm. Always
   require finite measurements.
4. The sham is a zero command through the same generation path. Require
   bitwise equality of its numeric image values with the binary64
   reference, an accepted fit, E and estimated FD each at most 10⁻⁶ mm,
   and fitted correlation within 10⁻⁸ of one. A failed sham blocks the
   entire comparison.
5. Verify all source and method fingerprints before and after each run.
   Report the published plan commit and digest, implementation digest,
   runtime versions, mask commitments and maximum independent discrepancies.
   Require two separate offline executions to produce byte-identical
   aggregate JSON before release. Check process cost separately. A failed
   verification, runtime limit, changed dependency or unexpected error
   leaves the endpoint unavailable. Preserve the failure and require a
   separate amendment before changing the design.

Release only the specified counts, per-command scalar diagnostics,
sign-pair summaries, provenance and controls. A command identifies a
generated perturbation of this one public phantom. Release no image
samples, masks, spatial coordinates, local input paths, individual
time series or fitted parameter vectors. Apparent changes may reflect
resolution, resampling or phantom symmetry. No challenge is an independent
acquisition, true head movement or a physical device fault.
