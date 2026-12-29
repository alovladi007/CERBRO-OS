# Aneurysm mask eligibility and repeat registration quality

**No mask passed the frozen format and geometry checks.** The primary
overlap experiment and the repeat volume measurement are unavailable.
Separately, global registration quality ranks were more similar within
the ten return-visit pairs than across different identifiers. This
secondary observation cannot establish local registration accuracy.

## Why the primary comparison stopped

The 198 lesion masks all matched the frozen source inventory. Checking
the NIfTI-1 headers produced the following first-failure counts.

| Header condition | Masks | Consequence |
| --- | ---: | --- |
| An extension flag and a voxel offset beyond the fixed header | 151 | The protocol excludes extensions. |
| Missing spatial units | 47 | Physical step size and voxel volume lack verified units. |
| Eligible under the original protocol | 0 | No voxel comparisons were run. |

Header extensions can be legitimate. The exclusion describes a limit of
the chosen reader. It does not establish corruption of the source data.
The separate units failure applies to the remaining 47 files, which
declared no spatial unit. We did not inspect extension contents, assign
millimeters, reinterpret the header or infer geometry from other scans.

The primary group had 0 of 104 eligible identifiers. The replication
group had 0 of 52. No overlap score, uncertainty interval, affine
control or repeat-volume estimate could be computed on these
acquisitions. Missing estimates must not be read as zero effects.
For transparency the code records extension failures separately from
unrecognized headers. This reporting distinction was added after the
initial format rejection without changing eligibility.

The offline implementation includes a generated positive control with
198 synthetic masks in the prespecified visit structure. For a centered
three-voxel-wide cube, a one-index displacement preserves the volume and
leaves two layers in common. The tests recover Dice 2/3 and Jaccard 1/2,
including comparison with the existing JavaScript mask reader on the
same bounded crops. The generated checks test the calculation alone.

## What return visits can show

We compared the first and last annotated visits for ten release identifiers.
These are repeat observations in one cohort. No attempt was made to match
individual lesions over time. The other 90 combinations pair a first
visit with the last visit of a different identifier. They reuse the same
observations, so they cannot count as 90 independent controls.

For each registration stage and metric, we ranked the ten first visits
and the ten last visits separately. We used midranks for ties. One place
in the ranking corresponds to 1/9 of the available range. A smaller
distance means the visits occupy more similar positions in this group.
It gives no direction of change and cannot establish better alignment.

| Registration step | Same identifier | Different identifier | Difference |
| --- | ---: | ---: | ---: |
| Standard template to structural MRI | 0.200000 | 0.385185 | 0.185185 |
| Structural MRI to vessel MRI | 0.300000 | 0.374074 | 0.074074 |
| Both stages | 0.250000 | 0.379630 | 0.129630 |

Each stage gives equal weight to neighborhood correlation and Mattes
mutual information. The last column subtracts the same-identifier distance
from the different-identifier distance. For the combined comparison,
46,942 of 3,628,800 possible reassignments of complete last-visit
measurements gave a distance as small as the observed value or smaller
(0.012936). An independent enumeration of every permutation matched the
exact count from dynamic programming.

This secondary result depends on exchangeability of the last visits.
Only ten identifiers contributed, and all had repeated annotations.
Anatomy, acquisition conditions and scanner settings could persist
between visits. Global registration summaries cannot establish accuracy
at a lesion boundary or identify the reason for the observed similarity.

## Who and what the release contains

The [Lausanne TOF-MRA Aneurysm Cohort](https://doi.org/10.18112/openneuro.ds003949.v1.0.1)
has 284 release identifiers and 296 sessions with registration measurements.
The [source paper](https://doi.org/10.1007/s12021-022-09597-0) reports 157
people with aneurysms. The public file inventories identify 156 distinct
folders with at least one lesion mask. The reason for this difference
is unresolved. We used the manifest counts throughout. Of 156 identifiers
with annotated visits, 146 had one visit, nine had two and one had three.
They contributed 167 sessions and 198 individual lesion masks.

**Annotation method is unknown in this analysis.** The paper describes
both manually fitted enclosing spheres and slice-by-slice contours. A
senior neuroradiologist checked the original radiologist's annotations.
The authors' assignment files matched the frozen Git blob IDs. Their
literal subject and session keys failed the complete-coverage requirement
for this release. We did not infer membership from dates, shape or folder
number. The pooled results cannot separate the two labeling styles.
A sphere can include tissue outside the vessel abnormality. No second
independent tracing was available.

## Provenance and use

The [frozen protocol](ANEURYSM-INDEX-PLAN.md) was published at
`1dd718828b5736c2336b2a65c39e4cd91d5b5aee` before any masks, measurement
CSVs or assignment lists were opened. The [aggregate JSON](ANEURYSM-INDEX-RESULTS.json)
includes the source inventory digests, aggregate input checksum, code
checksums, software versions, counts and full-precision estimates.

The [fixed-source reader](../scripts/aneurysm_source.py) checked the Git
and OpenNeuro object inventories. It read 198 compressed lesion masks
(20,947,315 bytes) and only the 40 registration files for the paired
check, plus release documentation and assignment metadata. All object
sizes and MD5s matched the single-part ETags in the frozen inventories.
Those inventories bind the public S3 snapshot used here. Matching paths
alone do not prove byte identity to the original Git annex. No raw scan,
demographic record, vessel atlas or clinical outcome was used.

Di Noto and colleagues at Lausanne University Hospital report regional
ethics approval, a waiver of written informed consent and anonymization
for their retrospective study. The [release metadata](https://github.com/OpenNeuroDatasets/ds003949/blob/896b8846d899acee68c0246cc987ca96e77267d4/dataset_description.json)
specifies [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
The authors' [assignment metadata](https://github.com/connectomicslab/Aneurysm_Detection/tree/5ecdf6e5b9a811e4ec7472c210dada42e60cc3dc/extra_files)
come from their Apache-2.0 repository. No individual labels, visit keys,
assignment files or measurement vectors are distributed with this study.
The findings do not establish clinical performance, an imaging diagnosis
or independent segmentation accuracy.

## Reproduce the audit

Use the [offline runner](../scripts/aneurysm_index.py),
[mask checks](../scripts/aneurysm_masks.py), [browser comparator bridge](../scripts/aneurysm_grid.mjs)
and [statistical calculations](../scripts/aneurysm_metrics.py).
Set `PRIVATE_ANEURYSM` to a dedicated directory outside the checkout.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python -B scripts/aneurysm_source.py "$PRIVATE_ANEURYSM"
python -B scripts/aneurysm_index.py "$PRIVATE_ANEURYSM" | cmp - docs/ANEURYSM-INDEX-RESULTS.json
CEREBRO_ANEURYSM_CACHE="$PRIVATE_ANEURYSM" python -B -m unittest discover -s tests -p test_aneurysm_index.py
```

The [routine tests](../tests/test_aneurysm_index.py) run offline with
generated inputs and the aggregate report when the cache variable is
absent. A byte-for-byte match requires the recorded software versions.
