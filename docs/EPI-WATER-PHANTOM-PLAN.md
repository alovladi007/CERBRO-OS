# A full EPI time series from a spherical water phantom

## Scope and timing

Freeze this engineering comparison before acquiring the image or computing
any endpoint. The release description, annex pointer, sidecars and publication
have been inspected. The earlier [three-frame Philips check](FMRI-MOTION-QC.md)
could not exercise censoring, nuisance regression or the
[slice-timing sensitivity analysis](FMRI-SLICE-TIMING.md) over a complete
scanner time series. Here we ask whether those numerical operations agree
with independent calculations and how much regional summaries change under
temporal interpolation. This phantom has no neuronal activity or anatomical
atlas. No target reduction in error or correlation is presumed.

## One permitted acquisition

Use [OpenNeuro ds000172, release 1.0.1](https://openneuro.org/datasets/ds000172/versions/1.0.1)
at [Git revision db43ca0](https://github.com/OpenNeuroDatasets/ds000172/tree/db43ca0eb71060163c98c24d98f3f65c6145664d).
The [release description](https://github.com/OpenNeuroDatasets/ds000172/blob/db43ca0eb71060163c98c24d98f3f65c6145664d/README)
identifies a spherical water phantom and a separate human cohort. Use **only**
`sub-phantom02/func/sub-phantom02_task-rest_acq-voxelsize555_bold.nii.gz`
and metadata. No human folders, participant tables, T1, field maps or other
runs. The Git annex pointer commits to 14,973,738 bytes and MD5
`c41caa1ba8c3ccb1ec5e23f24d86f44b`. Verify both before decoding and publish
the independently calculated SHA-256 with the results. Refuse changed objects.

Metadata comes from that Git revision. The root functional sidecar is
overridden by the specific phantom sidecar for corresponding keys.
Check these SHA-256 values before use.

| Object | SHA-256 |
| --- | --- |
| README | `d9482f745b4df5d79e55629b0eadb29cc038826e7788f27b535eb455498a997c` |
| dataset_description.json | `e75b56ffacded868a851860951c3159d5a53551dc8fc3b52a92ec12064b68dbf` |
| task-rest_bold.json | `9968e0bae1c3358ac880ebb43d521aaca5ef37a3b08dd8abccc5388b20044b74` |
| Matching phantom BOLD JSON | `9bf8f3b76ac30ddebe6edb94af90de462b1371e1b912095be22979a2987a8784` |

Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH,
[PLOS ONE 2016](https://doi.org/10.1371/journal.pone.0148393). The dataset
uses the [Public Domain Dedication and License 1.0](https://opendatacommons.org/licenses/pddl/1-0/).
Acknowledge OpenfMRI and NSF grant OCI-1131441 (R. Poldrack, PI).

## Processing rules

1. Expect the published 3 T EPI geometry of 64 × 64 × 24, nominal 5 mm
   isotropic voxels, TR 3 seconds and 150 time points. The paper also
   mentions three dummy scans. Allow 150 or 153 stored frames and report
   the actual number. Always discard the first four for paired analyses
   without inferring which scans are dummies. Check the original header,
   coded transforms, units and finite intensities using the existing QC.
   Stop on incompatible geometry. Do not repair headers.
2. Use volume index 4 as reference. Threshold it at 25% of its 99th
   percentile and retain the largest six-connected component. Dilate once
   with face neighbors for registration. Erode the original component
   once for measurement. Restrict both masks to coordinates at least two
   voxels inside each field boundary. Split the measurement voxels into
   eight geometric sectors at their mean coordinate on each stored axis,
   assigning equal values to the upper side. Require at least 64 voxels
   per sector. Use no labels from another scan.
3. Record native masked temporal QC over the complete run. Check the mean
   and root-mean-square successive difference (DVARS) directly from the
   voxels. Retain the unmodified sidecar's strict rejection by the operator
   because it lacks `SliceEncodingDirection`. The 24 published times
   uniquely identify the third axis in the expected shape. The
   [BIDS 1.2.0 rule](https://bids-specification.readthedocs.io/en/v1.2.0/04-modality-specific-files/01-magnetic-resonance-imaging-data.html)
   uses increasing slice index when this field is absent. Pass an explicit
   in-memory `k` to the timing calculation only after the axis, TR and any
   available header timing pass their checks. As a deliberately reversed
   order sensitivity test, repeat with `k-` only if the header permits it.
   Report any rejection. Never infer slice order from phase encoding.
4. First evaluate the timing operation on the native grid alone, independent
   of whether registration succeeds. Interpolate to 1.5 seconds after volume
   onset. Use the existing four-point cubic kernel and keep only targets
   whose full source support survives the initial discard. Compare per-sector
   RMS intensity changes and mean consecutive DVARS on the same targets.
   Independently solve the four monomial constraints on the interpolation
   coefficients. Recompute corrected intensities at stored (x,y) coordinates
   (16,24), (32,32), (48,40) on every slice and supported frame. A zero
   shift uses the original value.
5. Fit [six-axis rigid motion](FMRI-REALIGNMENT.md) to the fixed reference,
   one transform per original frame, with 6 mm and 0.10 radian limits and
   minimum correlation 0.90. Require every sector to retain at least 95%
   of its measurement voxels and at least 64 in the common field. Calculate
   displacement with a 50 mm radius. Reject the later frame when displacement
   exceeds 0.5 mm. Do not apply a DVARS threshold or additional padding.
   Require the reference to survive. No loosening the policy or substituting
   synthetic transforms after a failure. Report motion and censor counts
   separately from signal comparisons.
6. On supported targets use the original native temporal interpolation
   before spatial sampling and compare a control with spatial sampling
   alone. Hold the transforms, original indices, voxels and nuisance
   design identical between branches. Require at least 30 supported frames,
   20 residual degrees of freedom and condition number at most 1,000,000.
   Regress an intercept, original time and the six motion parameters using
   the existing projection with no extra high-pass terms. Check both sets
   of 28 sector correlations independently with a least-squares solve and
   normalized residual dot products. Report mean and maximum absolute
   paired correlation change and the same QC summaries as on the native
   grid. Compare unshifted controls across available timing orders on the
   same target indices. If motion, geometry or support fails, label the
   affected stages unavailable and preserve earlier results.

Use the numerical functions without generating clinical intake approvals
or claiming review of an anatomical alignment. Require maximum absolute
differences below 1e−7 for independent intensity and DVARS checks and
1e−8 for independent correlation checks. Record method digests, software
versions and the observed discrepancies. Use one compute thread and
less than 500 MB resident memory. Publish only aggregate results, code
and provenance. Preserve the original release and scripts unchanged.

The sphere provides no independent rigid motion ground truth. Near symmetry,
gradient drift, interpolation and common scanner noise can affect the fitted
angles, displacements and sector correlations. One acquisition has no
independent replication. Neither a smoother series nor a change in
correlation demonstrates better neuroimaging, equipment qualification,
biological connectivity or clinical usefulness.
