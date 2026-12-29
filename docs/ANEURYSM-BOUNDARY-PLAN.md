# Prospective check of physical boundary distance under a known one-index shift

**Planned study only.** Publish this plan before computing any boundary
endpoint on the release. The [original eligibility failure](ANEURYSM-INDEX-RESULTS.md),
[extension-aware overlap results](ANEURYSM-EXTENSIONS-RESULTS.md) and
[reader comparison](ANEURYSM-READER-RESULTS.md) are already known.
This is exploratory reuse of those same shapes and splits. It adds no
participants. The protocol does not authorize access or execute a study.

## Question and fixed endpoints

How much nearest-boundary displacement, in millimeters, does the browser
method measure when every foreground label is deliberately moved one
index? A physical translation is known, but a nearest boundary point
can differ from the point that moved. In particular, nearby tangential
points can keep this distance small.

The **primary endpoint** is the mean symmetric HD95 in mm, as defined
below, after six signed one-index shifts in the original primary group.
Repeat exactly in the original replication group as a secondary result.
Report descriptive means of surface Dice at **0.5 mm**, ordinary voxel
Dice, nominal translation length, missed reference fraction and excess
predicted fraction. The fixed tolerance lies between the previously
published mean in-plane and third-axis steps. It is an engineering choice
informed by prior geometry. No threshold sweep, model comparison,
significance claim or estimate of clinical error is planned.

## Source, privacy and frozen checks

Use only the existing approved, offline cache for Di Noto and colleagues,
Lausanne University Hospital, [OpenNeuro ds003949 v1.0.1](https://doi.org/10.18112/openneuro.ds003949.v1.0.1),
[CC0](https://creativecommons.org/publicdomain/zero/1.0/).
The [source publication](https://doi.org/10.1007/s12021-022-09597-0)
reports regional ethics approval, anonymization and waiver of written
consent. Preserve the restrictions of the [first plan](ANEURYSM-INDEX-PLAN.md)
and [extension follow-up](ANEURYSM-EXTENSIONS-PLAN.md). No downloads,
new sources, clinical data, linkage, model fitting, method assignment or
new registration endpoint. Keep identifiers, hashes of individual
objects, filenames, extension contents, coordinates, transforms,
volumes, images and individual scores private. Release aggregate counts
and summaries only after disclosure review.

Require the following SHA-256 commitments and the code and source pins
in the original receipts. Verify the plan and implementation digests
against a published revision before opening any source.

| Commitment | SHA-256 |
| --- | --- |
| Original report | `00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172` |
| Extension-aware report | `4a2ca35a7b68e1147aad6fbfe96fa340d0dd90d42ec033609e701367d6e62eed` |
| Reader comparison | `e208b44d23d94fa7e89a01f275534816968e151c471be0f9f0511d06ae52b73e` |
| Combined input commitment | `45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15` |
| [Fixed binary parser](../web/lib/lesion-masks.mjs) | `fc6c5ea9d2501761318f57ed697f8cb7aa3a5b076b44cbac7052507bd09f5078` |
| [Boundary comparator](../web/lib/lesion-boundaries.mjs) | `eba38845c4702875d5dc4e2592faa6629d072451e67b7bc9ed9dca0cd0e9be64` |

Use a verified closed inventory of three frozen listings and 242 source
objects, exactly as specified in the [reader staging amendment](ANEURYSM-READER-STAGING.md).
No unlisted files, links or cache changes. Verify identities and bytes
before and after each run. Require exact replay of the
[extension-aware aggregate](ANEURYSM-EXTENSIONS-RESULTS.json) by the
[unchanged operator](../scripts/aneurysm_extensions.py) before any new
measurements. Preserve the first zero-eligible result. The newer physical
check is limited to the extension-aware set.

## Eligibility and perturbations

1. Apply the original header audit to all 198 masks before any new
   foreground work. Keep all 47 without declared spatial units excluded.
   Never decode those voxel payloads or infer geometry. Require exactly
   151 millimeter-declared candidates, valid extension framing with opaque
   bodies, original dimension, affine, transform consistency, space code,
   datatype, literal 0/1 and finite-support checks. Reconfirm every
   previously eligible candidate. Do not infer the annotation method.
2. For each of the 151 candidates form the same exact binary crop as
   [the original code](../scripts/aneurysm_masks.py), with a one-index
   halo clipped at the native edges and the translated physical origin.
   Recheck the coded affine and all mapped corners to 0.001 mm per
   component, including basis steps on singleton dimensions. Use the same
   serialized NIfTI-1 float32 sform for both masks and both numerical
   implementations. Original extensions never enter the local clinical-file
   parser. Keep the original and all displaced foreground voxels in scope.
3. Translate by exactly −1 then +1 along each stored axis in order i, j,
   k. Discard every coordinate outside the original shape before
   linearization. Zero-fill otherwise. No wrapping, clamping, interpolation,
   registration or reorientation. Independently require exact agreement
   of foreground offsets after the crop change of basis, signed clipping
   counts and overlap counts with native finite-support calculations.
   Use the Euclidean length of the corresponding serialized basis column
   as the physical step. Do not assign anatomical direction names.
4. Use the original deterministic
   [identifier split and order](../scripts/aneurysm_metrics.py).
   Retain only identifiers with every source visit and every mask
   eligible. Require primary 77 of 104 identifiers, 85 visits, 100 masks,
   600 signed shifts and replication 41 of 52 identifiers, 44 visits,
   50 masks, 300 signed shifts. These exact denominators are mandatory.
   The additional candidate from an incomplete identifier contributes
   only to engineering checks. Never use masks, visits, signs, points or
   the ten previously compared repeat registrations as independent people.

## Calculation and falsification

For each pair, take the centres of all foreground voxels with any of
six face neighbors outside the grid or in background. Apply the full
mm transform to integer coordinates with a common origin removed.
Compute both sets of nearest Euclidean distances in double precision.
For each direction, take ascending rank `ceil(19 n / 20)` from one.
HD95 is the **larger** of the two values. With reference size R,
prediction size P and respective counts M and E strictly beyond 0.5 mm,
score surface Dice as `(R + P − M − E) / (R + P)` and error fractions
as `M / R` and `E / P`. Count voxel Dice with the unchanged overlap
operator. Ties at tolerance agree. This boundary convention counts
points equally without surface area weighting. Apply no rounding before
the tolerance check.

Require all of the following for all 151 candidates, using the exact
[local comparison API](LESION-BOUNDARIES.md) independently for each
pair. Its standalone limits apply to every pair. This is a series of
engineering perturbations per mask, outside the one-pair-per-person
scanner manifest workflow.

- Every identity control has Dice scores 1, HD95 zero and zero errors.
  Each of the three original one-basis-step affine-only controls must
  raise a grid mismatch. Require 151 identities and 453 rejections.
- Independently reconstruct all 906 shifted masks in Python from native
  foreground indices and derive boundaries by six-connected binary
  erosion with exterior background, using a finite cropped array. Check
  the foreground and boundary counts. Query both directions by
  `scipy.spatial.cKDTree` with Euclidean norm, one worker, exact search
  and no upper cutoff. Use the same affine representation and arithmetic
  order for the physical coordinates. Require exact directional error
  counts and absolute errors at most 1e−10 mm for each directional
  percentile and HD95, and 1e−12 for the two Dice scores. Do not round
  distances or move thresholds to repair a discrepancy.
- Swap the pair in JavaScript and require exchanged directional counts
  and percentiles, with symmetric HD95 and Dice under the same tolerances.
  For every shift with no clipping, the original boundary translates
  intact. Require equal boundary sizes, HD95 no more than step length
  plus 1e−10 mm and, for nominal steps below 0.5 mm by more than
  1e−10 mm, zero directional errors. Do not impose this displacement
  bound on clipped shapes.

## Uncertainty and withholding

Compute each measure per shift before averaging. Give equal weight to
the six signed shifts per mask, the masks in each visit, the visits
within each identifier and the identifiers in each split. In particular,
average directional **fractions** across shifts rather than pooling
their numerators and denominators. Reconcile the two mean voxel Dice
values with the original extension-aware aggregate to 1e−12.

For each split report the mean HD95 with a conditional 95% percentile
interval. Draw complete identifiers with replacement, preserving the
original split size and order of eligible input values. Use NumPy
`Generator(PCG64(seed))` with seed 394911 for primary and 394912 for
replication. Draw 20 consecutive batches of 500 by group size uniform
integer indices from zero inclusive to group size exclusive, average
the selected identifier means by draw and apply linear quantiles at
0.025 and 0.975 to all 10,000 draws. No cross-split pooling. Intervals
condition on the observed cohort, accepted file type and deterministic
perturbations. They omit labeling and eligibility uncertainty.

Use Linux CPython 3.12.16, NumPy 2.2.6, SciPy 1.15.3, NiBabel 5.3.2
and Node 24.24.0. Use a single numerical thread and one candidate at
a time. Require combined peak process memory at most 384 MiB, at most
60 MB private source and staging storage and 30 minutes per run.
Keep private directories mode 0700 and files owner-only outside Git.
Process expanded masks and controls in memory. Run generated controls
first, then require two independently started offline runs with
byte-identical aggregate JSON, separate resource logs and successful
exit codes. Publish hashes and versions, checks and prespecified split
summaries only. Keep a blocked status and withhold both groups on any
failed commitment, count, control, nonfinite or undefined pair (including
a fully clipped mask), unsupported input, resource overrun or mismatch.
No substitutions, altered thresholds or partial endpoints.

The shapes are released annotations of unknown method, potentially
including enclosing spheres. A synthetic index shift is neither an
independent tracing nor an observed scanner error. Shared release,
selection of header formats and repeated observations restrict inference.
This design cannot evaluate scanner differences, segmentation accuracy,
biological change, treatment value or clinical safety.
