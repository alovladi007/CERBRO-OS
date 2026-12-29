# Follow-up on the extension-bearing aneurysm masks

## Decision made after the first audit

The [original audit](ANEURYSM-INDEX-RESULTS.md) retained **zero**
lesion masks. It excluded 151 with header extensions and another 47
without spatial units. Its estimates remain unavailable. This is a
separate, exploratory follow-up prompted by those format findings.
We inspected aggregate first-header fields and the earlier visit-level
registration results. We have not read extension block descriptors,
interpreted extension bodies, decoded foreground labels or computed
overlap on any of these masks. Freeze this plan before doing so.

The question is whether a strictly bounded reader can use the 151
millimeter-declared files and measure how much spatial disagreement a
one-index displacement can hide while preserving label counts. The
displacements are synthetic. The labels are real released annotations
of unknown type. This cannot measure segmentation accuracy, clinical
usefulness, agreement with a second reader or actual registration error.

## Unchanged source and restrictions

Use only the existing verified private cache of
[Di Noto et al., Lausanne TOF-MRA Aneurysm Cohort v1.0.1](https://doi.org/10.18112/openneuro.ds003949.v1.0.1).
The [source paper](https://doi.org/10.1007/s12021-022-09597-0) describes
regional ethics approval and a waiver of written informed consent.
The release uses [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
Preserve every access, confidentiality, attribution and aggregate-only
rule of the [original plan](ANEURYSM-INDEX-PLAN.md). No new source
downloads, other acquisitions, participant linkage, clinical data,
training or assignment guesses. Keep one compute thread and private
0700 storage under 60 MB. Never emit extension data, individual headers,
positions, dates, identifiers or scores.

Verify the original plan and the [original aggregate](ANEURYSM-INDEX-RESULTS.json)
with SHA-256 `00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172`.
Require the same code digests for the initial read, calculations and
browser comparator. Recheck all frozen manifests and the combined
input SHA-256 `45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15`
before computing any new outcome. Do not repeat the paired registration
test or add its ten identifiers to the new denominators.

## Mandatory header audit

Perform the header scan across all 198 objects **before** scoring.
Retain exactly the known two groups. Forty-seven masks with absent
spatial units are ineligible whatever their other properties. Do not
decode their voxel data, supply missing units or assign a coordinate
direction. The 151 candidates must have a declared millimeter spatial
unit and an extension indicator. A changed release, unexpected group,
ambiguous encoding, framing error or geometry conflict blocks the
follow-up. Report failures without making repairs or trying a different
offset.

Follow the [NIfTI-1 header definition](https://github.com/NIFTI-Imaging/nifti_clib/blob/master/niftilib/nifti1.h)
with the following stricter bounds.

* Require the single-file magic and a 348-byte header. Resolve byte order
  from its header size and check the dimensions in that same byte order.
  Require positive three-dimensional shape, the original supported
  numeric storage, no scaling, finite header geometry and a total expanded
  size at most 512 MiB. Check that the declared payload fits that limit.
* Require a nonzero first extension indicator and three zero reserved
  bytes. Require a finite integer voxel offset on a 16-byte boundary,
  at least 368 bytes and at most 4 MiB from the start of the stream.
* Starting at byte 352, read two signed 32-bit fields per block in the
  header byte order. Require a size of at least 16, divisible by 16 and
  including the descriptor itself, and a nonnegative format code.
  Require each block to fit entirely before the voxel offset. Consume
  exactly the remaining block bytes as opaque bytes in bounded chunks.
  Never parse, execute, serialize, log or use the contents as metadata.
  Require 1–128 blocks ending exactly at the voxel offset. Reject short
  reads, terminators, gaps, overrun and unclaimed padding.
* Require all original qform, sform, space-code, determinant, spacing,
  corner and finite-value checks. The declared coded transforms are the
  only geometry used. In a visit with multiple candidate masks require
  equal dimensions and code, with all mapped corners agreeing to 0.001
  mm per coordinate, including a basis step on singleton axes. Stop on
  any conflict. Opaque contents cannot corroborate or resolve geometry.

## Voxel and comparator checks

Stream from the verified payload offset with the original byte order,
dimensions and datatype. Keep only literal unscaled binary labels
0 and 1, with both present and at most one million foreground voxels.
Never threshold, rescale or relabel anything. Require exact payload
length, valid gzip checks and no trailing bytes. A malformed stream or
unsupported encoding blocks the analysis. Count empty, nonbinary,
all-filled or excessively large masks as ineligible. All masks and visits
of an identifier must qualify to contribute.

Use the [original coordinate calculations](../scripts/aneurysm_masks.py)
and [comparator bridge](../scripts/aneurysm_grid.mjs). Independently
check the sparse foreground offsets against direct indexed coordinates
and the bounded adjacent-slice intersections. Check the [unchanged binary
reader](../web/lib/lesion-masks.mjs) on exact binary crops with adjusted
origins, including a clipped one-voxel halo. Do not pass original files
or extensions to the browser. Retain the original shape and byte caps.
Require supported crops for every included identifier. Verify identity,
all six shifted pairs, and rejection of the three deliberate affine-only
mismatches per evaluated mask. Any unequal count, absolute score error
above 1e−12 or accepted mismatch blocks the analysis. These controls
validate the crop comparison only. The private interface continues to
reject original extension-bearing files.

## Primary estimand and minimum coverage

Preserve the exact original 104 primary and 52 replication identifiers
and their ordering. Exclude a person with any missing-unit mask, invalid
mask or unsupported crop. Do not replace, redistribute or re-split
people after inspecting eligibility. Require at least 50 complete primary
identifiers, 25 complete replication identifiers and 100 contributing
masks across the two sets. These coverage floors prevent a small selected
remnant from standing in for the intended comparison. They are not a
power calculation. If any floor fails, publish the counts and withhold
both estimates.

Translate one voxel in each sign of each stored axis, with zero outside
the original grid. Drop displaced foreground beyond the field boundary
without wrapping, clamping or padding the source. For original size A,
translated size B and intersection I, the primary per-shift quantity is
the gap between the largest Dice allowed by counts alone and spatial
Dice, `2 (min(A,B) − I) / (A+B)`. Average equally over the six signed
shifts, masks within each visit, visits within each identifier and
identifiers within the primary group. A positive gap is hidden spatial
disagreement under this prescribed indexing error. No superiority test
or target effect is specified.

Report the primary mean and its 95% conditional percentile interval and
repeat the same analysis separately in the replication split. Use the
[original blocked summary](../scripts/aneurysm_metrics.py), 10,000
identifier bootstrap draws with PCG64 seeds 394901 and 394902 and
linear quantiles. Report mean volume ceiling, Dice, Jaccard, clipping
frequency, physical step size per stored axis, complete-case counts and
numerical checks. Do not use labels to infer annotation type. Do not
compute a new volume, registration or subgroup endpoint.

Every estimate conditions on accepted label files, header conventions
and this single release. Excluding an entire file type can select one
annotation workflow or acquisition period. A one-index step need not
represent equal millimeter displacements. The two groups share the
same release and cannot establish independent scanner generalization.
