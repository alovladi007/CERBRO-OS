# Offline realignment of a T1 scan and a BOLD series

The local imaging operator takes an approved anatomical NIfTI, an integer atlas
already registered to that anatomy and one four-dimensional BOLD acquisition.
It estimates a rigid T1-to-functional transform from reviewed landmarks and six
motion parameters per BOLD frame. It computes regional measurements using the
same in-field voxels throughout the run. It creates a single **private, run-level**
JSON report. No network, database, image export or external job is involved.

Use [the existing motion QC operator](FMRI-MOTION-QC.md) for an already realigned
series with motion estimates from another package. Applying motion correction
twice can change the signal.

## Operator procedure

Use an offline Linux environment with pinned, vetted dependencies. The
regression environment is CPython 3.12, NumPy 2.2.6, SciPy 1.15.3 and NiBabel
5.3.2. Preserve intake records and the reviewed source manifest. OpenNeuro
studies still need [the separate BIDS review and validation](OPENNEURO-REALDATA.md).
Confirm subject, session, contrast, atlas identity and scanner axes before
processing. Confirm the reviewed landmark pairs with visual inspection in
both images. No imaging algorithm or JSON field establishes permission.

Stage regular, single-link files in a private, user-owned 0700 directory outside
Git and all served paths. Use original or independently reviewed derivative
bytes. The three images and protocol must have different filenames in that
directory. Obtain the final protocol hash through the independent review
record. Execute from the pinned analysis checkout.

```sh
OPENBLAS_NUM_THREADS=1 python scripts/fmri_run.py "$PRIVATE_DIR/protocol.json" "$REVIEWED_SHA256" run.json
```

The CLI checks the protocol and image hashes before and after processing.
It rejects symlinks and existing output names. It writes through a temporary
file and exclusively publishes the final report with private permissions.
Use immutable staged inputs in a trusted environment. Hash checks cannot
defend against an operator who controls both the data and the review or an
input replaced and restored mid-run. Raw images, reports, review records,
transforms and derived features stay inside the approved environment.

### Protocol fields

Use a single JSON object with the following four keys. Every threshold is
provided by the study protocol. The generated regression fixture in
[verify_fmri_capacity.py](../tests/verify_fmri_capacity.py) illustrates the
input and analysis structure. Its thresholds serve a test signal only.

| Key | Required content |
| --- | --- |
| `schema` | `cerbro-landmark-rigid-bold-v1` |
| `inputs` | Exactly `t1`, `bold` and `atlas`. Each has `name` (a .nii or .nii.gz basename) and `sha256` (the hex digest of the actual file bytes). |
| `review` | `reviewer` identifier, ISO dates `reviewedOn` and `expiresOn`, `purpose` equal to `local-research`, booleans `processingCleared` and `landmarksIndependent` true, and `sourceReviewSha256` referencing the separate approved record. The CLI checks attestation fields. Verify the referenced source record and reviewer independently. |
| `analysis` | The policy and landmark fields below. |

| Analysis field | Definition |
| --- | --- |
| `fit`, `check` | Disjoint lists of paired landmarks. Each pair contains two three-number arrays, T1 first and reference BOLD second, in each scan's RAS+ millimeters. Supply 4–128 spatially distributed noncoplanar fit pairs and 3–128 noncollinear check pairs. |
| `max_error_mm` | Positive maximum permitted Euclidean error for every fit and held-out pair. |
| `reference`, `discard` | Zero-based reference frame and number of initial frames to exclude. The reference must survive censoring. |
| `max_translation_mm`, `max_rotation_rad` | Absolute per-axis search limits relative to the reference. Positive, at most 30 mm and 0.5 radians respectively. Fits touching a limit fail. |
| `min_correlation` | Minimum post-fit spatial correlation, strictly between zero and one. |
| `min_coverage`, `min_voxels` | Fraction in (0, 1] and positive integer count per region. The resampled/original volume ratio must lie between the fraction and its reciprocal. The common/reference voxel count ratio must reach the fraction. Both voxel counts must reach the minimum. |
| `radius_mm`, `fd_limit_mm`, optional `dvars_limit` | Positive displacement radius, displacement limit and optional raw DVARS limit in image intensity units. Leave the last absent or null to censor by motion alone. |

## Method and interpretation

1. Check dimensionality, coded transforms, spatial units, TR and data types.
   Require matching T1 and atlas grids. Fit a proper rotation by singular value
   decomposition of centered landmarks. Reject reflections, repeated points,
   poor spread, out-of-field landmarks and excessive independent error.
2. Pull the T1 image to the reference BOLD grid by trilinear interpolation
   and the atlas by nearest neighbor. Check each label's physical volume.
   The atlas must have at least two labels from 1 to 256. Zero is background.
3. Register each BOLD frame directly to the reference. Sample up to 2,048
   deterministic interior atlas points. Optimize normalized intensity
   differences first with a one-voxel Gaussian blur, then at native resolution.
   Cubic B-spline sampling uses mirror boundaries. Reject low contrast, poor
   conditioning, degraded fits, failed convergence and out-of-field final
   fit samples. The reported translations are millimeters along RAS axes.
   Extrinsic XYZ angles are radians about the reference volume center. The
   transform maps reference coordinates **into the moving frame** for sampling.
4. Intersect valid atlas support across every frame, including discarded or
   censored frames. Reject lost regions. Read the BOLD series again and
   sample each original frame once at the common reference positions for
   regional means and raw DVARS. The registration blur only affects fitting.
   Displacement and DVARS compare consecutive original frames.
5. Reuse [motion censoring and nuisance regression](FMRI-MOTION-QC.md).
   The design includes an intercept, elapsed-frame trend and six motion
   regressors. Require full rank, at least 30 retained frames and 20 residual
   degrees of freedom. The report orders T1 medians by positive label, then
   residual Pearson correlations by upper triangle. `registration.correlations`
   records the pre- and post-fit spatial correlations for each frame. Inspect
   the transform, landmark errors, region coverage, retained mask, FD, DVARS
   and model residual degrees of freedom together. Preserve the report's
   protocol, input and script digests and exact runtime versions for replay.

BOLD input is limited to 1.2 billion scalar values, 2.5 million voxels per
volume and 3,000 frames. The operator reads single frames in two passes plus a
reference read. Uncompressed NIfTI is preferable for long runs. T1 and atlas
are each capped at 32 million voxels. Input files have a 10 GiB size ceiling.
These are software limits. Budget memory for source volumes, masks, coordinate
arrays and optimizer working space.

## Independent checks and limitations

```sh
OPENBLAS_NUM_THREADS=1 python -m unittest discover -s tests -p 'test_fmri*.py' -v
OPENBLAS_NUM_THREADS=1 python scripts/verify_fmri_realign.py
OPENBLAS_NUM_THREADS=1 python tests/verify_fmri_capacity.py
```

The [fixture check](../scripts/verify_fmri_realign.py) pins five files shipped in
[NiBabel 5.3.2](https://github.com/nipy/nibabel/tree/5.3.2/nibabel/tests/data).
It compares T1 resampling with the stored SPM12 linear interpolation result.
The input transform is specified in the fixture's `make_moved_anat.py`. On the
916 common in-field voxels the maximum absolute discrepancy was 0.013621
intensity units and the mean absolute discrepancy was 0.000845. The 155
out-of-field locations are excluded explicitly. The test covers the
resampler only. No local SPM installation is invoked.

On the pinned Philips EPI scanner phantom, the three 64 × 64 × 9 volumes
retained 16,128 common mask voxels. Maximum estimated absolute translation
was 0.00849 mm per axis and maximum absolute rotation was 0.000264 rad
per axis. These are fitted values with unknown physical ground truth.
This short acquisition cannot support a connectivity estimate.

A further check creates copies of the first scanner volume with known
index shifts of (1, −1, 0) and (−1, 1, 0) voxels. The test compares the
recovered translations to the oblique scanner affine and requires less
than 0.00001 mm per-axis error and 0.000001 rad of spurious rotation.
The copies are digital perturbations of one frame. They add no independent
measurements and do not test physical tracking accuracy.

The separate oblique-grid regression generates a continuous test signal
at analytically inverse-transformed coordinates. Its 32 volumes exercise the
CLI, known six-axis motion, independent T1 landmarks, changed input rejection,
private export and a guard against materializing the full 4-D array. The
capacity run processed a 128 × 128 × 96 × 64 series with 100,663,296
generated float32 values. It retained all 64 frames with 56 residual
degrees of freedom. The largest absolute translation and rotation errors
per axis were 0.001704 mm and 0.001040 rad. Process peak resident memory
was 234,540 KiB on Linux with CPython 3.12, NumPy 2.3.5, SciPy 1.17.0
and NiBabel 5.3.2. This figure excludes the operating system's file cache
and storage for temporary inputs. Memory use depends on mask size and
spatial dimensions.
**All generated values are engineering tests and count as zero participants.**

Rigid registration cannot correct intravolume motion, susceptibility distortion,
physiological noise or lesions that change the spatial correspondence. This
operator does not supply slice timing correction, tissue segmentation, atlas
normalization or acquisition-specific distortion correction. Poor starting
alignment, repetitive textures and small masks can cause local optima.
Inspect registration visually and use an independent cohort and external
pipeline before interpreting biological effects. The tool is for research.

For coordinate conventions and visual review see [NiBabel coordinate systems](https://nipy.org/nibabel/coordinate_systems.html)
and the [SPM realignment tutorial](https://www.fil.ion.ucl.ac.uk/spm/docs/tutorials/fmri_preprocessing/realignment/).
