# How much overlap can a one-voxel indexing error hide?

## Scope and access

Freeze this protocol before opening any lesion mask, assignment list or
registration measurement. At planning time we inspected the article,
public documentation, author code and file manifests, including object
names, participant and visit counts, sizes and hashes. No model will be
trained. The primary experiment applies known **synthetic displacements**
to actual public annotations. A separate paired quality audit uses the
released measurements at return visits. Neither supplies two independent
segmentations of the same acquisition.

Use only the Lausanne TOF-MRA Aneurysm Cohort of Di Noto and colleagues,
[OpenNeuro ds003949 v1.0.1](https://doi.org/10.18112/openneuro.ds003949.v1.0.1),
[release description](https://github.com/OpenNeuroDatasets/ds003949/blob/896b8846d899acee68c0246cc987ca96e77267d4/README)
and [dataset license](https://github.com/OpenNeuroDatasets/ds003949/blob/896b8846d899acee68c0246cc987ca96e77267d4/dataset_description.json).
The [source paper](https://doi.org/10.1007/s12021-022-09597-0) reports
regional ethics approval and a waiver of written informed consent for
this retrospective study. It describes anonymization and public release.
We have no individual consent records and claim no additional consent or
ethics approval. The versioned data record declares
[CC0](https://creativecommons.org/publicdomain/zero/1.0/).
[OpenNeuro policy](https://docs.openneuro.org/policy/general.html) governs
reuse under the deposit terms. CC0 permits adaptation and redistribution
to the extent of the depositor's rights. It does not waive other people's
privacy rights or imply endorsement.

Publish only methods, code, nonidentifying release checksums and aggregate
results. Credit the data and paper. Do not publish masks, coordinates,
participant or session keys, per-object digests, individual QC, links
between records, or estimates for groups with fewer than ten distinct
identifiers. Use no demographic table, raw scan, skull-stripped image,
anatomical volume, vessel atlas, registration transform, patient outcome,
trained weights or other dataset. No attempts to identify participants.
No permanent change to the private [vascular review](VASCULAR-REVIEW.md)
or its input rules.

## Fixed inventory

Use the public Git tag `1.0.1`, commit
`896b8846d899acee68c0246cc987ca96e77267d4`. Check the following SHA-256
digests. Listing digests use compact ASCII JSON of sorted arrays of rows
with no trailing whitespace. Paths are relative to the dataset root.

| Pinned item | SHA-256 |
| --- | --- |
| README | `b66e136ee47c7a520d8c22380a9bdf7600b9bc387f5991a89f28c4d205faa23f` |
| dataset_description.json | `39baee3ef549835c0ae13c83eed3235a6597d7ea24b1f94bf361fc1f32fffc35` |
| Git mask and metrics inventory | `cb6a8fe3f7567b5d4264651bcd8c6cebecbda67b2fe0cec36572b4d9d67d0cac` |
| OpenNeuro object listing for lesion masks | `e19205c8610008cac521a0565dfb84cd90a4e39ab56dd1575aa4d7ecdd3c8b50` |
| OpenNeuro object listing for registration CSVs | `bf830a39568034c25d0e5a7d21d2b923efd134c6216b782b435865edd99fe658` |

The Git rows are `[path,mode,size,blob_id]` for the 790 symlinks in the
two selections. The corresponding public OpenNeuro S3 rows are
`[path,bytes,etag]` without ETag quotes. Require an exact path match.
Select only compressed `_desc-Lesion_<number>_mask.nii.gz` objects under
`derivatives/manual_masks` and the two registration CSV suffixes
`mni2struct` and `struct2tof` under
`derivatives/registrations/reg_metrics`. The 198 lesion masks total
20,947,315 compressed bytes. The 592 CSV files total 34,839 bytes.
Retrieve all masks but only the 40 metric files at the first and last
annotated visits of the ten repeat identifiers. Order sessions by the
release's sortable visit key without reporting dates or inferring elapsed
time. Check each fetched object's size and content MD5 against the frozen
single-part ETag inventory before decoding. Bind the final aggregate
to a SHA-256 over sorted `[path,sha256]` records for the actual inputs.
The S3 inventory is a contemporaneous snapshot. The separate Git path
inventory alone cannot prove byte identity across storage systems.

Use only ordinary public access. Keep inputs outside the checkout in a
private directory with mode 0700, owner-only files, no symlinks, under
60 MB total scratch usage. Read one mask at a time, with bounded inflation
in memory and one compute thread. Do not retain decompressed volumes.
Reject changed manifests, duplicate or missing expected keys, corrupt
data, unsupported access requirements or altered payloads. Report blocked
branches without substituting another cohort, changing tolerances, or
scoring a convenience sample of reachable objects.

## Annotation provenance and analysis units

The publication describes 284 people, including 157 with aneurysms.
The manifest has 284 distinct release identifiers and 296 sessions with
registration metrics, but **156** identifiers and 167 sessions with lesion
masks. Of these identifiers, 146 have one annotated visit, nine have two
and one has three. Retain this discrepancy. Do not invent missing masks,
treat absent annotations as empty masks or count distinct lesions as
distinct people. We cannot independently verify person identity.

One radiologist drew the labels, with a senior neuroradiologist checking
them. The authors describe two approaches. A manually sized enclosing
sphere is an approximate location and can include tissue outside the
lesion. A slice-by-slice contour follows its visible boundary. Their sizes
and shapes can affect sensitivity to a one-index shift. Their difference
cannot be attributed to the annotation technique alone because the groups
were acquired in sequence and were not paired or randomized.

Use only the two assignment lists under
[the authors' extra files](https://github.com/connectomicslab/Aneurysm_Detection/tree/5ecdf6e5b9a811e4ec7472c210dada42e60cc3dc/extra_files),
from their [Apache-2.0 repository](https://github.com/connectomicslab/Aneurysm_Detection/blob/5ecdf6e5b9a811e4ec7472c210dada42e60cc3dc/LICENSE).
Check `patients_with_voxelwise_labels.pkl` (1,034 bytes, Git blob
`1a532de64e5d47994f509eb0e1160697ffd2ca7d`) and
`patients_with_weak_labels.pkl` (7,103 bytes, Git blob
`721272cf0e029b60bc6adeb82087c60a999084ad`). Read only primitive literal
membership strings with a restrictive, nonexecuting parser. Never
deserialize arbitrary Python objects. Require complete and disjoint
membership across release sessions, consistent within person, and the
paper's 38 voxel-wise and 246 weak-label identifiers. Otherwise use
**unknown annotation method** throughout. Never infer method from shape,
size, numerical identifier, acquisition order or subject folder. Do not
redistribute the lists or copy the authors' code.

Before opening outcomes, sort the 156 mask-bearing identifiers by the
lowercase SHA-256 of UTF-8 `cerebro-ds003949-index-v1|` followed by the
exact release subject folder name. Assign the first 52 to a separate
replication group and the final 104 to the primary group. Keep all masks
and visits together. This is a new fixed participant split for a
measurement experiment, independent of the authors' training folds.
No fitting, threshold selection or exclusions based on observed effects.
Use both groups without retuning. For each metric average equally over
directions within mask, then masks within visit, then visits within
identifier and finally identifiers within group. For the primary
comparison require all expected visits and masks of an identifier to pass
geometry and label checks. Report attrition and reason counts.

## Geometry and implementation controls

* Require a single 3-D NIfTI-1 image with positive dimensions, exact
  payload size, no extensions, and at most 512 MiB uncompressed. Permit
  unscaled numeric intensities, finite and exclusively binary, with
  background zero and one foreground code of either 1 or 255. Document
  any exact 255-to-1 representation change. Reject empty masks, a
  missing background, multiple positive codes, nonidentity scaling,
  invalid units or malformed metadata. Limit foreground to one million
  voxels and skip any unsupported mask explicitly.
* Require millimeters, finite positive spacings from 0.01 to 100 mm and
  at least one valid coded qform or sform (codes 1–5). Require the same
  code and agreement to 0.001 mm per coordinate at all eight corners
  when both are present. Include a basis step for singleton dimensions.
  Require finite transforms, column lengths within 0.0001 mm of header
  spacing and absolute determinant above 0.0001 times the spacing product.
  Use the determinant for physical voxel volume. Require equal shape,
  code and corner agreement before combining masks in one visit.
  Never repair or infer geometry, resample or compare coordinates
  directly across visits.
* In the unchanged source grid translate the foreground by exactly +1
  and −1 index along each stored axis separately, filling outside support
  with zero. Discard out-of-field voxels. Do not wrap, clamp or reuse an
  opposite-edge voxel. Count clipping. Compute intersections directly in
  integer coordinates and check independently with bounded array slices.
  Verify identity, opposite directions' equal intersection sizes and
  consistent Dice and Jaccard from the confusion counts.
* Exercise the existing [browser mask comparator](../web/lib/lesion-masks.mjs)
  independently on exact local binary crops including a one-voxel halo,
  clipped at true field edges, with physical origin adjusted for the
  crop. Compare overlap counts and scores to the full-grid calculation.
  Keep the browser's original dimensions and byte caps. Report unsupported
  crops separately. A second control translates the **affine alone** by
  one voxel along each axis with identical voxel content. The comparator
  must reject these mismatched grids. Any inconsistent count, absolute
  score error above 1e−12 or missed mismatch blocks numerical verification.
  The crop exercise does not imply acceptance of original files by the
  private review interface.

## Outcomes

**Primary.** For original and shifted voxel counts A and B and common
count I, compare the largest possible Dice given only the two sizes,
`2 min(A,B)/(A+B)`, with spatial Dice `2 I/(A+B)`. Report their paired
difference, volume-only ceiling minus spatial Dice, in the primary
group. A positive gap measures how much spatial disagreement the counts
can conceal. Also report both terms, Jaccard `I/(A+B−I)`, clipping
frequency and axis-specific mean physical step sizes. A voxel step
does not represent a constant millimeter displacement. Repeat the same
summary separately for the replication group. Report pooled descriptive
summaries by verified labeling group when permitted. Report full
denominators. The experiment has no efficacy threshold.

Give a conditional 95% percentile interval for each group's mean gap by
resampling complete identifiers with replacement 10,000 times, with
NumPy PCG64 seeds 394901 for primary, 394902 for replication, 394903
for pooled voxel-wise, 394904 for pooled weak and 394905 for pooled
unknown. Use the frozen identifier order within each group and linear
quantiles. These intervals describe variation in this sample under the
specified perturbations. They exclude uncertainty in the labels,
selection, site, scanner and processing rules.

**Actual repeats, secondary.** Separately evaluate the ten identifiers
with multiple annotated sessions using their first and final annotated
sessions, pooled across the fixed split. Never call two visits duplicate
tracings. For each visit take the union of eligible lesion masks only if
all of that visit's masks pass and share geometry. Summarize the paired
absolute change in total labeled volume divided by the pair mean and give
its median. If fewer than ten complete pairs remain, withhold the volume
estimate. Enclosing spheres do not give anatomical lesion volumes.
Neither longitudinal lesion matching nor biological change is established.

For each of the two registration stages use both released quality
metrics, neighborhood correlation and Mattes mutual information. Require
one finite value per named metric, stage and selected visit. For each
metric and stage, rank first and last visits separately across the ten
identifiers using ascending midranks. For a first/last pair, average the
four absolute rank differences divided by nine. Compare mean distance
within identifiers with its mean over all off-diagonal pairings.
Summarize each stage and the combined mean. For the combined result give
the exact fraction of all 10! permutations of the complete last-visit
vectors with mean distance no larger than observed, including ties.
This check assumes exchangeability of the last visits under the null.
Withhold this branch if any pair, named metric or provenance check fails.
Keep this calculation independent of mask geometry eligibility.

These are global registration summaries. They cannot confirm local
alignment, identify a lesion or establish geometric accuracy. Scanner
changes, timing, selection into follow-up, anatomy and acquisition
differences can affect these descriptive results. Do not infer
segmentation accuracy, clinical outcomes, diagnostic performance,
inter-reader agreement or safety for clinical use.
