# Two readers agreed on 198 mask eligibility decisions

On December 29, 2026, the fixed JavaScript streaming reader and Python reference produced the same eligibility decision on **198 of 198** compressed masks. They matched the grid and **every ordered foreground voxel index for all 151 eligible masks**. Both excluded the remaining 47 because the header did not declare spatial units. No unit was inferred. This is evidence of reader interoperability on the specified release. It cannot establish whether a mask correctly identifies anatomy or pathology.

| Check | Count |
| --- | ---: |
| Pinned listings | 3 |
| Verified source objects, including 198 masks | 242 |
| Compressed mask bytes | 20,947,315 |
| Eligibility comparisons | 198 |
| Missing spatial units | 47 |
| Eligible framed extensions | 151 |
| Complete grids matched | 151 |
| Complete ordered foregrounds matched | 151 |

The [previous perturbation analysis](ANEURYSM-EXTENSIONS-RESULTS.md) required complete identifiers, so it used 150 masks from 129 visits and 118 identifiers. The 151 files here are the engineering denominator. This comparison does not add a person to that study, identify who made an annotation, change a prior result or enable extension-bearing masks in the original local clinical-file reader.

## Reproduction and provenance

- Di Noto et al., Lausanne University Hospital, [OpenNeuro ds003949, release 1.0.1](https://doi.org/10.18112/openneuro.ds003949.v1.0.1), CC0, [study](https://doi.org/10.1007/s12021-022-09597-0). Source files remain private to the authorized working environment.
- The [plan](ANEURYSM-READER-PLAN.md) specifies the controls, input commitments, exact comparisons and tolerances. The [first attempt](ANEURYSM-READER-BLOCKED.json) stopped at the directory inventory because of three unlisted JSON files. The [published amendment](https://github.com/alovladi007/CERBRO-OS/commit/65e0ea5b6068e075e5a5f0235405e3456080d3ca) preceded staging. No listing, mask, registration file or assignment file was omitted. No unlisted file was opened.
- On retry all 245 inventory entries were copied as stored to a separate 0700 directory. Source and copy together used 42,444,088 bytes. The same method lock was used. The checker verified the entire committed inventory before and after comparison. A separate bounded read again matched all 245 file identities and SHA-256 values against the staging record after the pass.
- Nine generated Node tests and eight generated Python tests passed. Chromium 143.0.7499.0 ran [generated worker controls](ANEURYSM-READER-BROWSER.json) only. The private run used Node 24.24.0 with Python 3.12.16, NumPy 2.2.6 and NiBabel 5.3.2 on one CPU. [Resource measurements](ANEURYSM-READER-RESOURCES.json) give 137.068 seconds elapsed, 46,104 KiB parent peak and 94,732 KiB child peak. Their conservative sum, 140,836 KiB, was below the 393,216 KiB limit.
- [Aggregate result](ANEURYSM-READER-RESULTS.json) SHA-256 is `e208b44d23d94fa7e89a01f275534816968e151c471be0f9f0511d06ae52b73e`. The [receipt tests](../tests/aneurysm-reader-receipt.test.mjs) verify commitments without access to private images.

After an authorized operator has verified the exact inputs and run all generated controls, use a private output directory outside the source cache and checkout. Use a new browser receipt from the actual runtime.

```sh
set -eu
umask 077
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
export MALLOC_ARENA_MAX=2 UV_THREADPOOL_SIZE=1
lock=df5aeb6fa679ae7b69eb50610ab15f4fcdc1802183aba525508dc62dd1a7cd09
test "$(python3 -I -B scripts/aneurysm_reader_check.py lock)" = "$lock"
python3 tests/extension-masks-browser.py > "$PRIVATE/browser.json"
taskset -c "$CPU" python3 -I -B scripts/aneurysm_reader_check.py verify "$CLOSED_CACHE" \
  --browser-receipt "$PRIVATE/browser.json" --code-sha256 "$lock" \
  > "$PRIVATE/result.json" 2> "$PRIVATE/resources.json"
```

Inspect the exit status and both reports before relying on the comparison. A blocked report has no eligible subset result.
