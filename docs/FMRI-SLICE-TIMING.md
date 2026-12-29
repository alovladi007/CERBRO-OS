# Native slice timing and censored fMRI connectivity

The [offline operator](../scripts/fmri_slice_timing.py) asks how much an explicitly timed native BOLD run changes regional connectivity under a fixed registration and censoring rule. It computes two estimates using **identical volumes, atlas voxels, spatial transforms and nuisance regressors**. Only one receives native-grid temporal interpolation. Their difference measures sensitivity to this processing choice. A smaller DVARS or a larger correlation is insufficient to establish better signal quality.

This stage follows [rigid realignment and anatomical review](FMRI-REALIGNMENT.md). That first pass supplies the motion estimates, atlas transform and source QC. This stage opens the same unmodified native four-dimensional acquisition and applies slice timing in its original voxel grid **before** resampling each target volume to reference space. The first pass never writes an intermediate resampled image. There is no second correction of previously motion-corrected data.

## Private operator procedure

Use an approved, isolated Linux environment and the same analysis checkout that generated the motion report. The tested versions are CPython 3.12, NumPy 2.2.6, SciPy 1.15.3 and NiBabel 5.3.2. No additional scientific package, account or network access is required.

1. Review data use, consent, de-identification and processing scope separately. For OpenNeuro, follow the [existing BIDS intake procedure](OPENNEURO-REALDATA.md). The timing tool cannot resolve inherited BIDS metadata, verify consent or approve a dataset.
2. Run the [first-stage protocol](FMRI-REALIGNMENT.md) against the original BOLD, T1 and T1-aligned atlas. Review the held-out landmark errors, native motion, reference, region coverage, censor thresholds and retained frames. Keep its unmodified output and approved protocol.
3. Place the original BOLD, original atlas, complete motion JSON and resolved acquisition JSON beside a new timing protocol in a private operator-owned 0700 directory outside Git, web roots and shared folders. Each file needs one link. Use plain basenames. Do not substitute an already slice-timed, spatially resampled, concatenated or reordered series. The first pass binds the anatomy. This stage does not require the T1 again.
4. Independently review the timing table against acquisition information, verify the motion report and all input digests, and lock the new policy **before** examining the paired result. Supply the reviewed protocol SHA-256 from the separate review record.

```sh
umask 077
python -B scripts/fmri_slice_timing.py "$PRIVATE/timing-review.json" "$TIMING_PIN" timing-report.json
```

The new report is private and specific to one run. Only consume it after a zero exit code. Output creation is exclusive and atomic. A changed input, method, prior binding or protocol prevents publication. The script never exports a NIfTI image, voxel series, motion coordinates, operator name, source filename or free-text sidecar field. Keep the remaining timing, frame indices, digests and derived measurements under the same access controls. They can still identify a recording.

## Timing protocol

Use one UTF-8 JSON object. Top-level keys are exactly `schema`, `inputs`, `review` and `analysis`. The schema is `cerbro-slice-timing-v1`. Duplicate keys are refused. The four inputs are `bold`, `atlas`, `motion` and `sidecar`. Each entry must contain only `name` and `sha256`, with its lowercase 64-digit digest. The motion report must come from `cerbro-landmark-rigid-bold-v1` with matching BOLD and atlas bytes and matching versions of its three Python files.

| Review field | Meaning |
| --- | --- |
| `reviewer` | Reviewer code of 2–80 letters, digits, dots, underscores or dashes |
| `reviewedOn`, `expiresOn` | ISO dates spanning the local processing day |
| `purpose` | `local-research` |
| `sourceReviewSha256` | SHA-256 of the independent source review |
| `processingCleared`, `timingVerified`, `nativeUncorrected` | Explicit true attestations for authorized processing, verified acquisition timing and native input |

These implementation limits serve research QC. Choose the analysis policy independently for each study. No analysis field has an implicit default.

| Analysis field | Requirement |
| --- | --- |
| `reference_seconds` | Common target offset in seconds from volume onset in [0, TR) |
| `before`, `after` | Additional preceding and following frames to exclude around every originally rejected frame, each 0–10 |
| `motion_terms` | 6 for original XYZ translations and angles, or 24 to add first differences and squares of both sets |
| `highpass_seconds` | Null for no extra cosine terms, or a period of at least four TRs yielding 1–96 cosine terms |
| `min_retained` | Minimum number of fully supported targets, at least 30 |
| `min_df` | Minimum residual degrees of freedom, at least 20 |
| `max_condition` | Maximum condition number for the normalized design, greater than 1 and at most 100,000,000 |

The [generated fixture](../tests/test_fmri_slice_timing.py) builds complete valid first-stage and follow-up protocols without human data. Copy its structure only. The approval fields and limits in the fixture are for tests.

## Slice acquisition and support

Use a resolved [BIDS MRI sidecar](https://bids-specification.readthedocs.io/en/v1.7.0/04-modality-specific-files/01-magnetic-resonance-imaging-data.html). This operator requires an explicit `SliceEncodingDirection` in addition to `SliceTiming` and `RepetitionTime`. Values are in seconds. The TR must match the NIfTI header. The direction is a **stored voxel axis**. For `i-`, `j-` or `k-`, reverse the timing list so its final entry applies to index zero. An affine reflection is unrelated to the sign of the timing list. Never sort the list by acquisition time. If the NIfTI header specifies a slice axis or slice times, they must agree.

Each slice must have one finite acquisition offset in [0, TR − DelayTime). Repeated offsets support simultaneous multiband acquisition. A declared multiband factor must match the number of slices at every distinct offset. This conservative rule excludes partially filled groups. Variable volume timing, unsupported axes, known prior slice correction and inconsistent metadata stop processing.

For a target at original frame index *t*, the fractional shift in TRs is

```text
d = (reference_seconds − slice_acquisition_seconds) / RepetitionTime
```

* Positive shifts use Lagrange interpolation on offsets −1, 0, 1 and 2. Negative shifts use −2, −1, 0 and 1. Zero shift uses the original sample alone.
* Restore the original censor mask from displacement, DVARS, discard and the first report's thresholds. Require exact agreement with its saved mask. Expand exclusions by the reviewed guards, including around discarded initial frames.
* Keep a target only if **all** source frames required by **any** slice are inside the run and eligible. The 24-term model also requires an eligible preceding frame. No wrapping, extrapolation, zero padding, interpolation through a gap or compression of the time axis occurs.
* Rebuild common region support over every original motion transform. Validate the original label counts and registered mean intensity at each retained frame, and check raw DVARS for every unbroken retained pair. Cubic spatial interpolation uses the first pass's transform and mirror-boundary convention. The fixed pose assumes one rigid transform per volume. The method cannot resolve motion within a volume.

## Joint projection and output

Build one design at surviving original frame indices. It contains an intercept, linear time, motion terms and any cosine drift terms. For *N* original frames the cosine columns are `cos(π k (t + 0.5) / N)`, with *k* from 1 through `floor(2 N TR / highpass_seconds)`. First differences use true neighboring frames. Center and scale nonconstant columns on retained rows, check rank and conditioning, then project by reduced QR once for both analyses. Reject dependent columns, insufficient support, unstable projection or negligible residual signal. The algebraic residual degrees of freedom do not adjust for temporal autocorrelation.

* `targetIndices` are zero-based frame numbers on the original run. `attrition` partitions rejected frames, guards, edges, invalid support and retained targets without overlap.
* `timing` gives the direction, acquisition offsets in array order, target and weights for lags −2 through 2. `lags` gives the subset actually needed.
* `timing.frequencyResponse` gives six probes of the temporal interpolation kernel alone, from 0.05 to 0.49 cycles per TR. At each frequency `gainRange` spans the smallest and largest output-to-input amplitude ratio over slices. `maxComplexDeviation` is the largest distance from the ideal fractional shift in the complex plane, combining amplitude and phase error. These probes use the interpolation weights and acquisition times. They measure neither the spectrum of this recording nor subsequent spatial and nuisance effects.
* `labels` and `commonVoxels` give the ordered atlas support. `connectivity.corrected` and `connectivity.unshifted` are upper-triangle Pearson correlations in that label order. Migration from the first-stage feature vector requires excluding its leading anatomical medians.
* `qc` reports per-region RMS shift, maximum discrepancy in the native mean audit and the paired mean DVARS before and after timing. When no consecutive targets survive, the paired DVARS result is null. The corrected DVARS never selects its own analysis rows.
* Provenance includes both protocol digests, the source-review digest, four input hashes, four method hashes, package versions and the timing policy. Hashes establish byte identity against independently retained expectations. They cannot detect fabricated reviews or a privileged operator replacing and restoring inputs during a run.

## Bounds and validation

Single-file NIfTI-1 and NIfTI-2 in `.nii` or `.nii.gz` are supported with millimeter coordinates, time in seconds, no header extensions and a data offset of at most 1 MiB. Maximum dimensions are 524,288 voxels per BOLD frame, 512 slices, 3,000 frames, 1.2 billion BOLD values and 32 million atlas voxels. Atlas planes are also limited to 524,288 values. Each image is limited to 10 GiB stored. The CLI sets numerical thread counts to one and a 390,000,000-byte virtual address-space ceiling. Actual feasibility also depends on the installed libraries and operating system. The native-frame cache holds at most five volumes. The atlas loads in planes. Large gzip inputs may be slower.

```sh
OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 \
  python -B -m unittest discover -s tests -p 'test_fmri_slice_timing.py' -v
```

The generated tests check all six timing directions, simultaneous slices, exact cubic trajectories, phase recovery on compressed NIfTI-2, gaps, edge exclusions, malformed headers and review changes. A separate 100-target cosine test reproduces the reported gain and error bounds across all six probe frequencies. An independent least-squares reconstruction checks the 24-motion-term design with five cosine regressors. A 48-volume oblique fixture passes through the original rigid-motion runner. The timing test retains 44 supported targets with 36 residual degrees of freedom. When every slice already matches the target, the original regional correlations are recovered within 1e−10.

A half-TR shift illustrates the cost of interpolation. With weights (−1, 9, 9, −1) / 16, a sinusoid at 0.05 cycles per TR retains 99.98% of its amplitude. At 0.49 cycles per TR it retains only 4.71%. Inspect the response for the actual acquisition table before comparing studies that use different timing patterns.

These checks use generated inputs only. No human acquisition was approved or evaluated in this stage. Cubic interpolation can attenuate high frequencies and overshoot during abrupt changes. Motion and timing assumptions, regional support and censor selection can all alter the comparison. This implementation does not claim equivalence to fMRIPrep or replace susceptibility correction, tissue segmentation, physiological monitoring, visual QC or external validation.
