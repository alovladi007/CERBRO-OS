# Private lesion boundary review

Open **Research labs → Neurovascular lab → Lesion and outcome review** at
`#research-labs/vascular-review` and use **Compare lesion boundaries**.
This separate local check measures distances between two pre-aligned
binary masks. A scanner summary describes the supplied data. Differences
can reflect acquisition, case mix, labeling, alignment or preprocessing.
No score has a clinical cutoff here.

Use authorized, de-identified files on a trusted device over HTTPS or
localhost. Confirm registration and matching anatomy separately. Verify
the reference process, scanner mapping, study eligibility, model freeze,
identities and independence before interpreting results. Prespecify the
physical tolerance and document its rationale. Zero through 100 mm inclusive
is an input bound. The interface supplies no recommended value.

## Three ways to use it

1. **Single pair** accepts one reference and one prediction. Select both
   NIfTI files and enter the tolerance. The tab displays the exact counts
   and rounded scores for this pair. It produces no export or project record.
2. **Scanner groups** accepts a dedicated mask manifest or a complete
   [vascular manifest](VASCULAR-REVIEW.md). Select the original files in
   any order. Keep one pair per person and one stable scanner code per
   instrument across sites.
3. **Reuse holdout files above** reads the original selections in the
   outcome section. The worker independently verifies the full vascular
   protocol, chronology, split, outcomes and hashes. The distance review
   uses only the held-out mask pairs and scanner codes. Its tolerance is
   outside the original outcome protocol. Keep the separate prespecification
   with the study. No vascular outcome result is required or changed.

**Measure boundaries** starts one local [module worker](../web/lib/vascular-boundaries-worker.mjs).
Changing settings or inputs invalidates the corresponding result.
**Cancel or clear boundaries** stops the worker and removes its report,
local selections and tolerance. Reused holdout files are cleared separately
with **Cancel or clear** above. Navigating away discards the view. This
workflow makes no network request with file content, saves no project
entry and writes no raw mask, point set, geometry or person-level score.
Clearing the tab cannot erase downloaded reports or the original files.

## Mask-only manifest

Use one UTF-8 JSON object of at most 2 MiB. Use exact keys, unescaped ASCII
codes, no notes and no duplicate keys. Digests are 64 lowercase hexadecimal
SHA-256 characters. The [manifest checks](../web/lib/vascular-boundaries.mjs)
require all of the following.

| Field | Value |
| --- | --- |
| `schema` | `cerbro-boundary-pairs-v1` |
| `sourceSha256` | Digest of the separately reviewed private source inventory |
| `toleranceMm` | A JSON number matching the entered tolerance in millimeters |
| `pairs` | List of 5–256 objects with only the four fields below |

| Pair field | Value |
| --- | --- |
| `person` | Unique, case-insensitive private code of 1–64 letters, digits, hyphens or underscores |
| `scanner` | Instrument code M and three digits |
| `reference` | Object with only `name` and `sha256` |
| `predicted` | Same two fields for the prediction |

Each image needs a distinct basename ignoring case, with 1–96 letters,
digits, hyphens or underscores before `.nii` or `.nii.gz`. Hash the exact
file including its compression. Select every listed image once and no
extras. The file hashes are verified locally. A repeat of the same
nonempty reference labels on the identical decoded shape, code and
affine also fails, even if the storage type or compression changed.
This guard can reject true identical references. It cannot detect all
repeat acquisitions, copied predictions or multiple codes for one person.
Resolve failures at the source. Never alter a label or transform to
make an input pass.

## Physical definition

The [unchanged binary reader](../web/lib/lesion-masks.mjs) requires a
single-file, fixed-header 3-D NIfTI-1 image without extensions, literal
uint8 or int16 values 0 and 1, no scaling and millimeter units. Its coded
qform or sform must be finite and nondegenerate. Two declared transforms
must agree. Both masks need equal shapes and space codes. Mapped corners
must agree to 0.001 mm per coordinate, using a basis step on singleton
axes. A failed geometry check blocks scoring, including for empty masks.
No resampling, drawing, inference of units or registration is performed.

The [boundary method](../web/lib/lesion-boundaries.mjs) is
`cerbro-voxel-centre-boundaries-v1`.

- Each foreground voxel with at least one of its six face neighbors
  outside the grid or in background contributes one centre. Cavities,
  disconnected components and finite image edges count. A diagonal
  neighbor alone cannot expose a face. Each centre has one vote even
  when several of its faces are exposed.
- For integer indices `i,j,k`, use the first three coordinates of each
  mask's own affine times `[i,j,k,1]`. A common translation is removed
  before adding basis terms for numerical stability. The complete transform
  preserves effects of anisotropy, rotation, reflection and shear. Accepted
  submillimeter header differences remain in the distances.
- From each reference point take the minimum Euclidean distance to any
  predicted point, and vice versa. Multiple points can share a neighbor.
  The two directional 95th percentiles use ascending rank `ceil(19 n / 20)`
  counting from one. **HD95** is the larger of these two values in mm.
  It can overlook a small isolated error.
- With `R` reference points and `P` predicted points, let `M` count
  reference points missed and `E` count excess predicted points. These
  counts use directional distances strictly greater than the supplied
  tolerance. Equality counts as agreement. **Surface Dice** is
  `(R + P − M − E) / (R + P)`. This centre-count convention is sensitive
  to resolution and orientation. It is distinct from an area-weighted
  mesh or surfel score. **Voxel Dice** uses twice the number of coincident
  foreground indices divided by the total foreground count.
- Distances use double precision without a margin at the threshold. A
  zero tolerance requires exact centre coincidence in the computation.
  The displayed values are rounded only after scoring.

| Pair | Both Dice scores | HD95 and directional percentiles | Directional errors |
| --- | --- | --- | --- |
| Both nonempty | Measured separately | Measured | Count points beyond tolerance |
| Only reference empty | Zero | Undefined | All predicted points excess |
| Only prediction empty | Zero | Undefined | All reference points missed |
| Both empty | Undefined | Undefined | Zero points on each side |
| Invalid or over limit | No report | No report | Entire review stops |

## Scanner summaries and disclosure

The scanner export (`cerbro-scanner-boundaries-v1`) reports distinct
people, empty cases, numbers contributing to each estimate, equally
weighted means of defined pair scores and pooled point counts. The pooled
surface score recomputes the formula from the totals. Larger boundaries
therefore carry more weight in the pooled result. An absent denominator
gives `null` in JSON and a dash in the table.

A mean requires at least five contributors. Point summaries require five
or more people on every side with positive support. If any scanner has
only 1–4 people overall, with defined Dice, with defined HD95, with positive
references or with positive predictions, the entire scanner breakdown is
withheld. Empty counts and support sizes can still reveal rare cases.
Releases of overlapping groups can disclose differences. Keep the report
private pending disclosure review.

The export contains scanner codes, the declared source hash, the original
manifest hash, the vascular protocol digest if applicable and an analysis
digest. The latter is SHA-256 over UTF-8 compact JavaScript JSON with keys
`method`, `manifestSha256` and `toleranceMm` in that order. Digests bind
the settings and selected bytes. They cannot prove a prospective freeze,
source inventory completeness or authorization.

## Bounds and verification

The browser checks files sequentially with 64 MiB per file before and
after inflation, 32 million voxels per image, 1 GiB across mask files and
512 million decoded values across both sides of the batch. The search
uses an exact balanced spatial index over physical points, bounded
subtree boxes and squared Euclidean lower bounds. Tied nearest points
have the same distance. No all-pairs matrix or approximate fallback is used.

The ceiling is 150,000 boundary points per mask and two million per batch.
Each point scanned during box construction or partitioning and each
visited search node costs one work unit. Limits are 32 million per pair
and 120 million per batch. The view additionally cancels a worker after
two minutes. Unsupported or over-budget inputs produce no partial export.

The [numerical tests](../tests/lesion-boundaries.test.mjs) compare against
an independent all-pairs oracle on generated masks. The [workflow tests](../tests/vascular-boundaries.test.mjs)
check file integrity, scanner denominators, duplicate detection, small
groups, worker outputs and holdout compatibility. The [browser fixture](../tests/vascular-boundaries-browser.py)
uses generated NIfTI files only. Run the local numerical checks with Node 24.

```sh
node --test --test-concurrency=1 tests/lesion-boundaries.test.mjs tests/vascular-boundaries.test.mjs tests/lesion-masks.test.mjs tests/vascular-review.test.mjs
```

The [Lausanne protocol](ANEURYSM-BOUNDARY-PLAN.md) describes a future
controlled check on real released shapes. This workflow has no such
completed validation or evidence of clinical performance.
