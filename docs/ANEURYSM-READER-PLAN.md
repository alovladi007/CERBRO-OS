# Can a streaming JavaScript reader recover the same binary masks as Python?

This prospective engineering check concerns the original single-file NIfTI-1
objects in the authorized Lausanne cache. Publish this plan before implementing
the reader or reopening any inputs for this check. The two earlier studies
already establish the expected counts. The new question is whether an
independent reader reproduces **every eligibility decision, grid and foreground
index** without retaining a dense image.

The [original study](ANEURYSM-INDEX-RESULTS.md) retained 0 of 198 masks.
The [follow-up](ANEURYSM-EXTENSIONS-RESULTS.md) accepted 151 for individual
checks and used 150 after requiring complete identifiers. Its JavaScript
check used binary crops with adjusted origins. The original file encodings
and expanded sizes cannot be inferred from crop success.

Keep both studies, their reports, the [fixed-header reader](../web/lib/lesion-masks.mjs),
its comparator and the vascular and oncology input contracts unchanged.
Implement a separate opt-in module with a streaming API. Do not add a
fallback to any existing reader. No real mask or extension goes into a
browser, a hosted service or a browser test.

## Source and locks

Use only the existing private cache for Di Noto and colleagues, Lausanne
University Hospital, [OpenNeuro ds003949 v1.0.1](https://doi.org/10.18112/openneuro.ds003949.v1.0.1),
[CC0](https://creativecommons.org/publicdomain/zero/1.0/) and the
[source paper](https://doi.org/10.1007/s12021-022-09597-0).
Preserve all access, confidentiality and attribution limits of the
[original plan](ANEURYSM-INDEX-PLAN.md) and [follow-up plan](ANEURYSM-EXTENSIONS-PLAN.md).
No new downloads, scans, clinical records, participant linkage, annotation
assignment, registration analysis or model fitting.

| Required reference | SHA-256 |
| --- | --- |
| [Original report](ANEURYSM-INDEX-RESULTS.json) | `00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172` |
| [Follow-up report](ANEURYSM-EXTENSIONS-RESULTS.json) | `4a2ca35a7b68e1147aad6fbfe96fa340d0dd90d42ec033609e701367d6e62eed` |
| Sorted input commitments | `45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15` |

Before decoding any header verify both report bytes, both plan hashes,
all source and code hashes recorded there, and the original versions of
CPython 3.12.16, NumPy 2.2.6, NiBabel 5.3.2 and Node 24.24.0. Record
the published revision and digest of this plan and lock the new code
before the private run. Check the release and three listing digests using
the offline [source inventory](../scripts/aneurysm_source.py). Reproduce
the original size and checksum rules for all 242 inputs, then the SHA-256
of the canonical sorted path and SHA-256 pairs. The two assignment files
and 40 selected registration files enter this integrity check only.
Require 198 compressed masks totaling 20,947,315 bytes. Reject stale,
changed, missing, repeated or unverified inputs.

## Streaming and confidentiality

Use one CPU, one numeric thread and one mask at a time. Keep the 0700
owner-only cache outside the checkout, below the original 60 MB storage
limit and read-only throughout. Open regular owner-only files without
following links, require one hard link, verify length and stable file
identity, and recheck each compressed file against its previously verified
SHA-256 on use. Use an incremental hash and bounded reads for mask inputs.
The earlier whole-file convenience functions cannot be used for masks.

Use a local Python coordinator and one Node child connected by private
binary pipes. Keep framing length-delimited with explicit size checks.
Feed compressed bytes in chunks of at most 8 KiB with backpressure.
Process expanded bytes in chunks of at most 1 MiB, skipping opaque data
in slices of at most 64 KiB. Permit bounded inflater buffers, the fixed
header, framing state, sparse foreground arrays and verification metadata.
Never collect the whole compressed file, expanded image, extension body
or a dense mask. Write no extracted files. Release each mask's state
before starting another. Bound the Node heap at 96 MiB. Require the sum
of parent and child peak resident sizes to stay below 384 MiB. Measure
elapsed time and peaks separately from the deterministic comparison.

Keep names, paths, individual checksums, dates, identifiers, headers,
coordinates, labels, extension bytes and individual comparisons out of
logs and reports. Send the child only the stream and bounded comparison
inputs in memory. It may return fixed control statuses only. Suppress raw
errors and child diagnostics. No output file inside the private cache.

## Original file contract

- The release input is a gzip stream containing one 3-D single-file NIfTI-1
  image. Limit stored bytes to 32 MiB per object and expanded bytes to
  512 MiB including extensions. Require a 348-byte header in either byte
  order, single-file magic `n+1\0`, then four indicator bytes. Use the
  same byte order for numeric fields and the payload.
- Check the low three spatial-unit bits before reading labels. Zero units
  with four zero indicator bytes and offset 352 form the sole expected
  exclusion. Stop at the fixed header for these objects. Never impute
  units or use another image to supply a coordinate system. Other
  undeclared or nonmillimeter combinations block verification.
- Candidates require millimeters, nonzero first indicator and three zero
  reserved bytes. The finite integer voxel offset must be 368 bytes to
  4 MiB inclusive and divisible by 16. At byte 352 begin 1–128 opaque
  blocks. Read signed 32-bit size and code. Require nonnegative code,
  size including its descriptor of at least 16 bytes, divisible by 16
  and no larger than the remaining header region. Skip exactly the
  declared body. Reject gaps, overruns, terminators, partial descriptors
  and leftover padding. Never interpret, execute or expose extension data.
- Require three positive dimensions and only 0 or 1 for unused dimensions.
  Allow unsigned and signed integers of 8, 16, 32 or 64 bits and IEEE
  float32 or float64 with an exactly matching NIfTI type and bit width.
  Compare 64-bit integer labels without rounding through floating point.
  Require slope 0 or 1 and intercept 0. Reject any unsupported encoding.
- Require spacing 0.01–100 mm, finite transforms and at least one coded
  qform or sform with code 1–5. If both exist require equal codes and
  agreement within 0.001 mm per coordinate at all eight grid corners.
  Use a basis step on singleton axes. Reject invalid quaternions and
  inconsistent handedness. Use the coded sform when present. Require
  column lengths within 0.0001 mm of spacing and absolute determinant
  above 0.0001 times the spacing product. Never repair or resample.
- Validate size arithmetic before allocation. Require exact expanded
  length equal to offset plus voxel count times item size, clean gzip
  completion including checksum and length, and no excess payload.
  Only literal 0 and 1 are eligible. Reject nonfinite values, 255,
  empty and all-filled masks, or more than 1,000,000 positives. No
  thresholding or label conversion. Store increasing 32-bit unsigned
  indices in original NIfTI order with the first dimension fastest.

## Verification order and decision

1. **Generated controls first.** Exercise both byte orders and all
   supported types, compressed and uncompressed test streams, multiblock
   opaque extensions, split descriptors and labels, oblique and reflected
   grids and singleton axes. Use known coordinates and independent Python
   fixtures. Exercise 128 and 129 blocks, malformed or truncated blocks,
   bad reserved bytes, invalid offsets, dimension and size limits, missing
   units with a payload that must never be requested, conflicting or
   singular geometry, scaling, invalid labels, foreground limits, corrupt
   or short gzip, extra bytes, cancellation and comparison mismatches.
   Check that the old reader continues to reject extension-bearing inputs.
2. **Browser compatibility.** Exercise the same new module in a local
   Chromium worker with generated fixtures and network access restricted
   to loopback assets. Use standard bounded Blob slices, streams,
   `DecompressionStream` for gzip and cancellation. Reject unsupported
   compressed input when a required capability is unavailable. No
   full-file digest buffer, file upload, persistence or third-party call.
   Record the tested browser version. Require both runtime checks before
   using the private cache.
3. **Header gate.** After provenance passes, run the pinned Python
   [header logic](../scripts/aneurysm_extensions.py) on gzip file streams
   and independently inspect the headers in JavaScript. Give JavaScript
   only the first 352 expanded bytes for each missing-unit exclusion.
   For candidates, let each reader verify framing up to the declared
   offset without decoding labels. Require per-object agreement, exactly
   47 missing-unit exclusions, 151 candidates and 151 framed blocks.
   Check every candidate grid against the others in its visit using the
   same shape, code and corner limits. Finish this gate for all 198
   before decoding any foreground.
4. **Independent full-stream comparison.** Reopen only the 151 eligible
   objects. Use the unchanged Python `header` and `payload` functions on
   bounded gzip streams. Independently process the original compressed
   bytes in Node using the new browser-compatible module. Do not supply
   Python's offset, grid or labels to the JavaScript parser. Compare
   after decoding. Require exact agreement on eligibility, dimensions,
   byte order, numeric encoding, extension count, payload offset, space
   code, positive count and every ordered foreground index. Require
   mapped corners within 0.001 mm per coordinate and absolute determinant
   difference at most `1e-8 × max(1, Python voxel volume in mm³)`.
   Compare sparse indices in bounded binary chunks. Do not score crops
   or re-estimate any prior endpoint.
5. **Report once for the fixed inventory.** A pass requires every control,
   all 198 header decisions and all 151 complete candidate comparisons
   to agree within the stated limits. Any unexpected eligibility change,
   failure, timeout, incomplete coverage or resource violation blocks
   the check. Give a fixed aggregate reason without scoring a subset.
   Preserve failures and publish any protocol amendment separately
   before a changed run. Release only reviewed aggregate coverage and
   pass counts, tool versions, source and method commitments and resource
   measurements.

The 151 candidates are an engineering denominator. The follow-up's
complete-record analysis remains at 150 masks, 129 visits and 118
release identifiers. Annotation assignment stays unknown. Agreement
would establish interoperability on this release and the tested runtime
paths only. It cannot establish clinical utility, segmentation accuracy,
anatomical alignment, inter-reader agreement or support for arbitrary
NIfTI extensions.
