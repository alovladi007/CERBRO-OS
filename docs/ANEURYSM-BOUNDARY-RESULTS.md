# Boundary distances after deliberate one-index shifts

In the primary group, moving a released aneurysm mask by one index gave
a **mean HD95 of 0.480902 mm** (conditional 95% interval 0.463034 to
0.498384 mm). At a fixed tolerance of 0.5 mm, the mean share of reference
boundary points outside tolerance was **9.23059%**. The replication
group had a mean HD95 of 0.477356 mm and a missed fraction of 11.29282%.

These shifts were generated from existing annotations. The measurements
describe how the boundary comparator responds to a known change of
indices. No prediction model, second tracing or actual scanner movement
was involved.

## Denominators and results

The [prospective protocol](https://github.com/alovladi007/CERBRO-OS/blob/0a7f1454608173e4ba78ba3945c7165f12791f4f/docs/ANEURYSM-BOUNDARY-PLAN.md)
specified an exploratory reuse of the [previous overlap study](ANEURYSM-EXTENSIONS-RESULTS.md).
The average physical steps along each axis and the earlier overlap
results were already known. The 0.5 mm engineering tolerance lies between
the earlier mean in-plane and third-axis step lengths. It has no
established clinical meaning.

| Group | Release identifiers | Visits | Masks | Signed shifts |
| --- | ---: | ---: | ---: | ---: |
| Primary | 77 of 104 | 85 | 100 | 600 |
| Replication | 41 of 52 | 44 | 50 | 300 |

The fixed-header [original audit](ANEURYSM-INDEX-RESULTS.md) still
retains **zero of 198** masks. The separate extension-aware reader
excluded 47 with missing spatial units and verified 151 with millimeter
units and well-framed extensions. It skipped the bodies of those
extensions. All 151 candidates contributed to numerical checks. One
belonged to an incomplete identifier. Requiring all visits and masks per
identifier left the same 150 masks, 129 visits and 118 identifiers in
both the overlap and boundary studies. Neither the
[reader comparison](ANEURYSM-READER-RESULTS.md) nor the earlier repeat
registration check adds anyone to these denominators.

| Mean or interval | Primary | Replication |
| --- | ---: | ---: |
| HD95 (mm) | 0.480902 | 0.477356 |
| Conditional 95% interval for mean HD95 (mm) | 0.463034–0.498384 | 0.449809–0.506542 |
| Nominal translation length (mm) | 0.480902 | 0.477356 |
| Surface Dice at 0.5 mm | 0.907700 | 0.887072 |
| Voxel Dice | 0.867786 | 0.850104 |
| Missed reference boundary points | 9.23059% | 11.29282% |
| Excess shifted boundary points | 9.22931% | 11.29282% |

Mean HD95 and mean commanded step length agree at the precision of the
aggregate in each group. A nearest point may differ from the point
that moved. Equality of the two means does not show identical
point-by-point displacements. The average of the earlier three axis
means agrees with each reported mean step to within 2 × 10⁻¹⁶ mm.
Both voxel Dice values exactly match the earlier aggregate.

A mean HD95 below 0.5 mm can coexist with a substantial share of
points outside that tolerance. Each shifted pair has its own distance
distribution. We average the pair-level percentiles and the pair-level
fractions separately. The interval estimates uncertainty in a **mean**.
It does not enclose 95% of individual displacements.

## How the scores were computed

For each source mask, move the foreground one index in each sign along
each of the three stored axes. Discard any foreground crossing the
native image boundary, with no wrapping. Verify exact binary crops
with a clipped one-index halo and adjusted physical origin.

A foreground voxel with at least one exposed face contributes one
boundary centre. Measure its nearest Euclidean distance in millimeters
to the opposite boundary using the complete serialized affine. Repeat
in reverse. Take the larger of the directional 95th percentiles, using
ascending rank `ceil(19 n / 20)` from one. This is the HD95 for the pair.
The missed fraction counts reference points farther than 0.5 mm from
the shifted boundary, divided by the number of reference points.
The excess fraction reverses these roles. Surface Dice counts points
at or within tolerance across both sides and divides by the two point
counts combined. Each centre has equal weight regardless of area.
Voxel Dice requires exact foreground overlap. The two Dice measures
therefore answer different questions.

Compute each measurement first within a shift. Average equally across
six shifts within masks, masks within visits, visits within identifiers
and identifiers within each group. The percentages above are means of
fractions. No point or repeated mask creates a new independent person.
For each interval, resample entire identifiers with replacement within
the same split, preserving group size. Use 10,000 PCG64 draws with seeds
394911 and 394912 and linear percentiles at 2.5% and 97.5%. The intervals
condition on the retained groups and imposed perturbations. They omit
uncertainty from annotation and selection.

## Independent checks

The [JavaScript bridge](../scripts/aneurysm_boundary.mjs) calls the
[boundary comparator](../web/lib/lesion-boundaries.mjs) on the exact
binary crops. The [Python verifier](../scripts/aneurysm_boundary.py)
reconstructs the shifts from native coordinates, finds six-face
boundaries by binary erosion and queries SciPy's exact Euclidean
nearest-neighbor search. The verifier checks the complete shifted
foreground sequence, clipping counts and overlap before accepting the
distances. Both runs first reproduced the previous extension-aware
aggregate byte for byte.

| Control | Result |
| --- | ---: |
| Identity comparisons | 151 passed |
| Deliberately mismatched affine pairs | 453 rejected |
| Exact signed foreground comparisons | 906 passed |
| Independent distance and Dice comparisons | 906 passed |
| Reversed comparisons | 906 passed |
| Shifts without clipping, tested against the physical step bound | 905 |
| Clipped shifts, excluded from that bound only | 1 |
| Largest observed absolute distance discrepancy | 0 mm |
| Largest observed absolute Dice discrepancy | 0 |

The additional six engineering comparisons came from the candidate
outside the complete-record analysis. A clipped shift still contributes
to the measurements when its identifier qualifies. No changes to any
earlier eligibility rule or browser mask reader were made. The offline
checks use Node and Python. Browser controls use generated files only.

## Scope and access

Di Noto and colleagues, Lausanne University Hospital,
[OpenNeuro ds003949 v1.0.1](https://doi.org/10.18112/openneuro.ds003949.v1.0.1),
[CC0](https://creativecommons.org/publicdomain/zero/1.0/). The
[source study](https://doi.org/10.1007/s12021-022-09597-0) reports
regional ethics approval, anonymization and waiver of written informed
consent. The assignment metadata could not establish which masks were
manual contours and which were enclosing spheres. The annotation method
is unknown. File exclusions may select acquisition periods or annotation
workflows. A release identifier stands in for a person. Both groups
come from the same release. These data cannot establish scanner
generalization, anatomical accuracy, disease status, biological change,
segmentation performance or an acceptable alignment threshold.

## Reproduce under the approved offline conditions

The [aggregate receipt](ANEURYSM-BOUNDARY-RESULTS.json) has SHA-256
`e5fca2f48671a7e54b69f8f868303572e7d7999ab9bc47b8244d3d2c593b6544`.
Two fresh sequential runs of the
[published implementation](https://github.com/alovladi007/CERBRO-OS/commit/4cae7499f4fe96672e57c3ce457503bd865859d4)
exited successfully and produced byte-identical receipts. Private
file identities and bytes were rechecked. Linux peak accounting
conservatively adds the parent's peak RSS to the largest peak across
serial child processes, including version probes and the original bridge.

| Run | Internal seconds | Parent KiB | Largest child KiB | Sum KiB |
| --- | ---: | ---: | ---: | ---: |
| 1 | 116.373 | 87,200 | 87,200 | 174,400 |
| 2 | 159.424 | 87,616 | 87,616 | 175,232 |

Both stayed below 393,216 KiB and 1,800 seconds. Use Linux, CPython
3.12.16, NumPy 2.2.6, SciPy 1.15.3, NiBabel 5.3.2 and Node 24.24.0.
Run the generated checks before any approved study replay. Use one
allowed CPU, a separate empty private output directory and the
[closed staging procedure](ANEURYSM-READER-STAGING.md). Set `ORIGINAL`
to the approved original cache and `CLOSED` to the verified working copy
of exactly three listings and 242 objects outside Git. Keep both
read-only during the run and all directories owner-only. The tool
does not download data. A refusal withholds both groups.

```sh
set -eu
set -C
umask 077
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
export MKL_NUM_THREADS=1 MALLOC_ARENA_MAX=2 UV_THREADPOOL_SIZE=1
lock=af6bee841b58c7b4ac85494507b218b7ab9a94126375da67f5b23b88c8a19320
taskset -c "$CPU" node --test --test-concurrency=1 tests/lesion-boundaries.test.mjs
taskset -c "$CPU" python -I -B tests/test_aneurysm_boundary.py
test "$(python -I -B scripts/aneurysm_boundary.py lock)" = "$lock"
for i in 1 2
do
  taskset -c "$CPU" python -I -B scripts/aneurysm_boundary.py verify "$CLOSED" \
    --original "$ORIGINAL" --code-sha256 "$lock" \
    > "$OUT/boundary-$i.json" 2> "$OUT/boundary-$i.log"
done
cmp "$OUT/boundary-1.json" "$OUT/boundary-2.json"
cmp "$OUT/boundary-1.json" docs/ANEURYSM-BOUNDARY-RESULTS.json
```

Review both resource logs before relying on a replay. Only aggregate
measurements and checks are published. Keep images, offsets, headers,
visit identifiers and source-level digests private.
