# Independent structural MRI and mean EPI alignment check

[The local verifier](../scripts/epi_registration.py) evaluates a **frozen** rigid transform from T1-weighted MRI to a mean echo-planar image (EPI). It checks held-out landmarks, two brain masks, field coverage and the effect of twelve small changes to alignment. It never fits a transform, chooses a replacement, generates a mean image or changes the inputs.

The [existing realignment tool](FMRI-REALIGNMENT.md) estimates alignment to a single BOLD reference frame. Its `t1ToBoldMm` matrix applies here only if a reviewed derivative uses that exact reference coordinate system. Independently verify the reference, axes, motion correction, frame selection and averaging history. Use held-out measurements that were never used to fit, select, tune or accept the proposed transform. Keep the two masks independent of that transform. Warping one mask onto the other would make the overlap test circular.

**Only generated images have exercised this workflow.** No participant, site, scanner or clinical performance has been established. This separate operator does not qualify a site or advance the [private MRI review](MRI-QUALITY-REVIEW.md) automatically.

## Private execution

Use a trusted offline Linux workstation with approved local research data. The tested environment uses Python 3.12, NumPy 2.2.6, SciPy 1.15.3 and NiBabel 5.3.2. Set `CASE` to the absolute canonical path of an owned 0700 directory outside Git, served paths and sync folders. Use regular, owned, single-link, owner-only files. Obtain the final protocol SHA-256 from the independent approval record. Keep that record separate from the working copy.

```sh
umask 077
python -I -B scripts/epi_registration.py "$CASE/protocol.json" "$REVIEWED_SHA256" audit.json
```

| Exit | Interpretation |
| --- | --- |
| 0 | A private report records `within-reviewed-limits`. All specified checks were measurable and within the supplied policy. Independent visual review remains necessary. |
| 3 | A private report records `review-required`. Retain the measurements, issue list and any reason a comparison was unavailable. |
| 1 | The run was refused or failed. Investigate the inputs, local permissions and protocol before trying again. |

The operator takes a nonblocking cooperative directory lock, verifies each input before analysis and again before publication, and checks the script digest for changes. A 0600 JSON report is published under a new basename through an exclusive hard link. Existing results are never overwritten. Use immutable staged files. Local hashes and attestations cannot authenticate reviewers or protect against an actor controlling the workstation. A crash can leave an owner-only temporary file.

The report contains per-pair summaries, policy, software versions and hashes of the script, protocol and five staged inputs. It omits image samples, masks, paths, names, reviewer, matrix and landmark coordinates. Hashes and summaries may still identify a pair. **Keep the whole report inside the approved environment.** There is no cloud submission, browser import, image export or project sync.

## Required protocol

Use a UTF-8 JSON object of at most 1 MiB with exactly the six keys below. The [generated fixture](../tests/test_epi_registration.py) constructs the complete object in `fixture` and `PrivateOperator.setUp`. Its numbers serve synthetic tests only. Freeze the protocol, pairing, acquisition records, derivation history, landmarks, masks, perturbation sizes and tolerances before computing the audit.

| Key | Required value |
| --- | --- |
| `schema` | `cerebro-epi-registration-audit-v1` |
| `inputs` | Five records named `t1`, `meanEpi`, `t1Mask`, `epiMask` and `sourceReview`. Each contains exactly `name`, a basename, and `sha256`, the 64 lowercase hexadecimal digits for those file bytes. Require distinct digests. The signed-off review document may be .txt, .pdf or .json up to 4 MiB. The code checks its bytes. An independent reviewer checks its contents. |
| `review` | `purpose` equals `local-research`. Supply a 2–80 character `reviewer` code using ASCII letters, digits, dot, underscore or hyphen. Use current inclusive ISO dates `reviewedOn` and `expiresOn`. Set `processingCleared`, `pairAndMeanVerified`, `transformFrozen`, `masksIndependent` and `landmarksIndependent` to true only when established. |
| `t1ToMeanEpiRasMm` | A 4×4 array applying a proper rotation and translation to T1 world points in RAS+ millimeters to produce mean EPI world points. The last row is `[0,0,0,1]`. Rotation orthogonality tolerance is 10⁻⁶. Reflections, scale and shear are rejected. Convert voxel, LPS and opposite-direction transforms independently before review. |
| `landmarks` | Exactly `fit` and `check`. Each pair is `[[T1_R,T1_A,T1_S],[EPI_R,EPI_A,EPI_S]]` in native RAS+ millimeters. Include all fit pairs for a landmark-based fit. Use an empty `fit` array for an independently obtained transform with no fit landmarks. Each nonempty set requires 4–128 pairs spanning three dimensions. `check` is mandatory. Nearest voxels must be distinct across sets within each image, in field and inside the corresponding brain mask. |
| `policy` | The ten numerical fields below. No tolerance is inferred from the supplied images. |

| Policy fields | Bounds and meaning |
| --- | --- |
| `maxLandmarkMm` | Positive upper bound for every paired Euclidean error after mapping the T1 point. Report RMS and maximum separately for each set. |
| `minSpreadMm` | Positive minimum spatial spread. For each point cloud, divide its smallest centered singular value by the square root of the number of landmarks. Use the smaller of the two native spreads. Degenerate point sets are rejected before scoring. |
| `minFieldFraction`, `minForegroundFraction`, `minDice` | Each in (0, 1]. Require all three on each native grid separately. |
| `shiftMm`, `turnDegrees` | Each in (0, 30]. Apply both signs along or about each RAS axis separately. |
| `minCommonSamples`, `minCommonFraction` | Integer 512–16,384 and fraction in (0, 1]. Both must hold for the fixed comparison sample. |
| `minNmiMargin` | In (0, 1). Minimum nominal normalized mutual information minus the largest perturbed score. A tie or an improvement under perturbation always requires review. |

### Supported image files

Use contiguous, extension-free, single-file NIfTI-1 or NIfTI-2 in .nii or .nii.gz, each at most 68 MiB on disk. The reader decodes bounded blocks and checks the exact payload and gzip end. Each input must be three-dimensional with 4–512 voxels per axis. T1 and its mask may contain up to 16,777,216 voxels each. Mean EPI and its mask may contain up to 2,500,000 each. Real integer or floating-point scalar storage may use at most four bytes per voxel. Scaled image values must be finite as float32. Identical T1 and EPI intensity arrays on equal-size grids are rejected. Masks must contain both 0 and 1 and no other value, with identity scaling.

Require millimeter units, voxel sizes from 0.05 to 20 mm, orthogonal directions and at least one coded sform or qform in scanner or aligned anatomical space. When both are coded, they must have the same code and agree within 0.05 mm at every grid corner. Each mask must match its image's shape, code and affine within 10⁻⁵ per matrix entry. The two acquisitions may have different sizes, spacings, obliquity and storage handedness.

## Interpreting the comparisons

1. **Physical coverage.** If A and E map native voxel indices to T1 and EPI world coordinates and T is the supplied transform, use E⁻¹TA to sample the EPI mask on the anatomical grid. Use its inverse on the EPI grid. Round to nearest voxel, resolving half ties upward within 10⁻⁷ index units. Outside-field samples have no foreground. For each grid, report native foreground N, pulled foreground P, intersection I and native foreground in the other field F. Field coverage is F/N, foreground agreement is I/N and Dice is 2I/(N+P). Native mask volume uses the absolute voxel determinant. Cropping and coarse voxels may yield strongly different scores on the two grids.
2. **Matched support.** Sample all EPI foreground voxel centers up to 16,384. Above that cap, use the central rank of each equal-count stratum in NIfTI storage order. Compare the frozen mapping with six translations and six right-handed rotations about the physical centroid of the entire EPI mask. Each change acts after T in EPI world space. Pull T1 intensities by trilinear interpolation. Require foreground support in the T1 mask at every position, using interpolated mask weight ≥ 1 − 10⁻¹⁰. Near-integer indices within 10⁻⁷ are snapped. Every score uses exactly the same retained EPI voxels. The common fraction uses the sampled count as its denominator.
3. **Contrast.** Use 16 equal-width bins per modality, clipping at the 2nd and 98th percentiles on the common support. Pool all 13 T1 samples per location for one set of T1 edges. The EPI edges are also fixed. Compute normalized mutual information as (H(T1)+H(EPI))/H(T1,EPI) using empirical Shannon entropies. Higher values indicate stronger intensity dependence even across reversed contrast. The report gives all 13 scores and the margin. Fewer than 512 common samples, a collapsed percentile range or fewer than four occupied bins for either modality at any position makes the comparison unavailable. If the numerical floor is met but a stricter coverage rule fails, the scores remain visible with a warning.

This is a local sensitivity test. Distortion, partial volume, sparse sampling, smooth or symmetric anatomy, shared preprocessing, mask errors and interpolation can change the margin. It has no calibrated error probability. A favorable score can coexist with a locally wrong alignment, wrong session or anatomical mismatch. Inspect overlays and independent landmarks, especially near distorted regions. The operator cannot determine identity, establish the independence of landmarks and masks, correct susceptibility distortion or establish clinical suitability.

## Generated regression checks

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1 \
  python -I -B -m unittest discover -s tests -p test_epi_registration.py -v
```

The fixture uses an oblique anisotropic grid, reversed voxel storage, inverted intensity contrast and known geometry. Controls include a coarser EPI, a crop, a wrong transform direction, known shifts and rotations, total loss of support, flat contrast, background changes, malformed headers and masks, changes to staged inputs, expired review, file links and exact report replay.
