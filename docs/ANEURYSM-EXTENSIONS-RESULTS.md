# A one-voxel shift can preserve volume while losing spatial overlap

The primary group had an average **spatial Dice score of 0.867786**
after moving a real annotation one voxel. The two label counts alone
would have allowed a Dice score of 0.999994. Their mean gap was
**0.132209** (conditional 95% interval 0.120086 to 0.144491).
The separate replication group had a gap of 0.149896.

These are deliberate indexing errors applied to released annotations.
They reveal a limitation of volume checks. They do not estimate the
frequency of errors in this dataset or the accuracy of a segmentation
system. There is no second independent tracing.

## Which masks passed?

The [original plan](ANEURYSM-INDEX-PLAN.md) required a fixed NIfTI
header without extensions. Its [original results](ANEURYSM-INDEX-RESULTS.md)
remain **0 of 198 eligible**. That audit also reported a separate
registration check in ten repeat participants. We did not rerun it or
add those ten to the counts below.

After seeing the header exclusions, we published a separate
[follow-up plan](ANEURYSM-EXTENSIONS-PLAN.md) at
`f218adc9c0c2936b031fbf6cafafe7e46b288933` before inspecting extension
blocks or scoring any image labels. The follow-up asked whether the 151
extension-bearing masks could be read without changing their geometry.

| Check | Count |
| --- | ---: |
| Original source masks | 198 |
| Still excluded for missing spatial units | 47 |
| Declared millimeters and correctly framed extensions | 151 |
| Eligible for individual numerical checks | 151 |
| Included after requiring every visit and mask per identifier | 150 |
| Included visits | 129 |
| Included release identifiers | 118 |

The [reader](../scripts/aneurysm_extensions.py) checked the byte order,
dimensions, units, coded geometry, payload size and
[NIfTI-1 extension framing](https://github.com/NIFTI-Imaging/nifti_clib/blob/master/niftilib/nifti1.h).
Each candidate contained one validly framed extension. The reader skipped
its body without interpreting the contents. All 151 candidates used
literal 0 and 1 labels. We supplied no directions or units and changed
no source values. The additional loss of one mask arose from requiring
complete records across every mask and visit of an identifier.

## Matched comparisons

A one-index step along the stored axes has different physical lengths.
We moved each mask once in each sign of each of the three axes, counting
only foreground that remained inside the grid. No value could wrap to
the opposite face. The shifts are synthetic and the original labels
are the reference. For counts A and B and intersection I, the largest
possible Dice allowed by the counts is `2 min(A,B)/(A+B)`. Spatial
Dice is `2 I/(A+B)`. We averaged their difference equally over the six
shifts, then masks within each visit, visits within each identifier
and identifiers within each split.

| Group | Included identifiers | Visits | Masks | Shifts | Volume ceiling | Spatial Dice | Mean gap | 95% interval |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Primary | 77 of 104 | 85 | 100 | 600 | 0.999994 | 0.867786 | 0.132209 | 0.120086 to 0.144491 |
| Replication | 41 of 52 | 44 | 50 | 300 | 1.000000 | 0.850104 | 0.149896 | 0.129845 to 0.172094 |

| Group | Jaccard | Clipping frequency | Mean i step (mm) | Mean j step (mm) | Mean k step (mm) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Primary | 0.772514 | 0.018038% | 0.399545 | 0.399545 | 0.643615 |
| Replication | 0.747626 | 0.000000% | 0.406583 | 0.406583 | 0.618902 |

Clipping frequency is the equally weighted share of shifts with any
loss of foreground at the boundary. The gap was computed at full
precision before rounding. Intervals use 10,000 bootstrap draws per
split, resampling entire identifiers. Both splits met the prespecified
coverage floors of 50 and 25 complete identifiers and 100 contributing
masks across the splits. The intervals describe sampling variation
within the retained groups and omit selection and annotation uncertainty.

## Cross-checks and limits

The [coordinate calculation](../scripts/aneurysm_masks.py) agreed with
bounded array slices. The [JavaScript bridge](../scripts/aneurysm_grid.mjs)
passed exact binary crops with adjusted physical origins to the unchanged
[mask comparator](../web/lib/lesion-masks.mjs). All 906 shifted comparisons
agreed on overlap counts and scores, with maximum absolute score
discrepancy zero. All 453 affine-only mismatches were rejected.
These checks covered 151 candidate masks. The complete-record rule
retained 900 of those 906 comparisons for the analysis. The private
browser reader still rejects the original extension-bearing files.

The source paper describes both enclosing spheres and manually traced
contours. The assignment lists failed the original release coverage
check. The annotation method remains unknown, and exclusion by file
type could select one labeling workflow or acquisition period. A
sphere may contain tissue outside the aneurysm. A release identifier
is our unit for keeping visits together. Identity was not independently
checked. The two groups share one dataset. They cannot validate an
unseen site, a scanner's alignment, biological change, a clinical
diagnosis or model performance.

## Reproduce

The [aggregate JSON](ANEURYSM-EXTENSIONS-RESULTS.json) binds this run to
the original report, exact inputs, code and versions. Use the verified
cache from the [first release](ANEURYSM-INDEX-RESULTS.md). No additional
network access is required. The reference run used CPython 3.12.16,
NumPy 2.2.6, NiBabel 5.3.2 and Node 24.24.0. The parent and comparator
processes peaked at 47,792 KiB and 51,452 KiB respectively.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python -B scripts/aneurysm_extensions.py "$PRIVATE_ANEURYSM" | cmp - docs/ANEURYSM-EXTENSIONS-RESULTS.json
CEREBRO_ANEURYSM_CACHE="$PRIVATE_ANEURYSM" python -B -m unittest discover -s tests -p test_aneurysm_extensions.py
```

Without the cache variable, the [tests](../tests/test_aneurysm_extensions.py)
use generated examples and the public aggregate only.

Di Noto and colleagues, Lausanne University Hospital,
[OpenNeuro ds003949 v1.0.1](https://doi.org/10.18112/openneuro.ds003949.v1.0.1),
[CC0](https://creativecommons.org/publicdomain/zero/1.0/). The
[source paper](https://doi.org/10.1007/s12021-022-09597-0) reports
regional ethics approval, a waiver of written informed consent and
anonymization. Only aggregate checks are released here.
