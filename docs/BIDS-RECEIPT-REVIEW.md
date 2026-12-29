# Check restored OpenNeuro evidence without reopening source files

Use the standalone [receipt reviewer](../scripts/bids_receipt_review.py) when a second researcher has a restored copy of the public research files, a separate CAMRI validation report, or both. The reviewer needs the public reference files in either case. It checks their consistency and can compare a detached aggregate from a previously authorized run. It opens no MRI or EEG payload, invokes no validator, runs no restored code and performs no network or Git operation.

**An evidence match grants no access.** The output always sets `processingCleared`, `independentExecutionVerified` and `validatorInvoked` to false. Obtain scope, reviewer identity, source terms, revocations and current authority through the institution's independent process before any new source access. See the [processing boundaries](OPENNEURO-REALDATA.md), [signed custody controls](CORPUS-LIFECYCLE.md) and [operator preflight](BIDS-JOB-PREFLIGHT.md).

## Independent handoff

1. Keep the checker and reviewed digests separately from the backup being examined. For this version the checker SHA-256 is `7336759c4458b56cb7cdf16b33e13be802c5b5abe69ed801907654460a0c2133`. Obtain that identity or a reviewed copy through a trusted channel. A copy of this document recovered from the same backup cannot authenticate the checker.
2. Establish the expected public evidence manifest through the independent release record. This historical set uses `c39848e52fba15330fff732de8714569df3bcc50f07e8279d6b8620f81692c08`. Reject a different manifest, even if the recovered checkout is internally consistent. New versions require a separate review.
3. For a detached full report also obtain its exact SHA-256 through a separate handoff from the original run. Preserve its original bytes, operator record and process exit status under appropriate controls. Hashing a restored copy and accepting its own digest cannot detect a replaced record.
4. Use trusted Python 3.12 on an offline POSIX host. Set `REVIEWER` to the verified script, `PUBLIC` to a quiescent restored checkout and `PIN` to the separately established manifest. Use absolute, canonical paths without symbolic links. The directory should have no concurrent writers. The reader checks regular files, length, timestamps and identity before returning. These checks do not provide an atomic filesystem snapshot.

To review the restored public set alone, run

```sh
python -I -B "$REVIEWER" --public-root "$PUBLIC" --expect-manifest "$PIN"
```

To include a detached CAMRI aggregate, supply the exact file path and the separately recorded digest. Never supply a private cache directory, raw validator output, credentials, participant records, a BrainVision report or a control-only report. Command arguments can be visible to other local operators. Use a protected account and keep logs local.

```sh
python -I -B "$REVIEWER" --public-root "$PUBLIC" --expect-manifest "$PIN" \
  --camri-report "$REPORT" --expect-report "$REPORT_PIN"
```

Exit zero requires every requested evidence comparison to match. Inspect `detachedReport` before describing the result.

| Status | What it establishes |
| --- | --- |
| `not-supplied` | Only the public reference set was checked. |
| `identical-reference-bytes` | The supplied file matches the published aggregate byte for byte. A reference copy produces this result. |
| `same-report-reformatted` | The parsed JSON data match, including timing and memory. Representation differs. |
| `matching-findings-resource-variation` | Only one or more allowed resource measurements differ after parsing. Their origin and accuracy remain unconfirmed. |

A nonzero exit means incomplete or inconsistent evidence. Preserve the first failure and resolve the named gate independently. A mismatch cannot establish the underlying cause. No detached report, digest, path, process measurement or arbitrary error text is copied into the output. Do not count copied or reformatted reports as independent runs. Even different timing values can be manufactured.

## What the manifest binds

The fixed 23-file set in `FILES` includes the CAMRI plan, two public reports, both reports embedded in the browser evidence module, five BrainVision metadata modules, and fourteen Python files including the five launch dependencies. Each required file is at most 64 KiB. To recompute the manifest independently, map each listed relative POSIX path to the lowercase SHA-256 of its exact bytes. Serialize the map as ASCII JSON with sorted keys, no whitespace and no trailing newline. Hash those bytes with SHA-256. The checker is pinned separately. Unlisted checkout files and live institutional policy are outside the manifest.

- **BrainVision ds004148 1.0.0 stays on hold.** The metadata-only development diagnostic reported 541 errors and 45,492 warning instances. The checker reconciles all ten comparison screens and verifies the order confound. Just 33 of 60 people passed the eyes-closed versus eyes-open metadata screen. Task order predicted the labels across the retained recordings in both reported sessions. No waveform performance follows. Completing the [BrainVision review](BRAINVISION.md) requires authorized full-snapshot access, review of the channel and size discrepancies, independent selected-file SHA-256 checks, complete validation and a separately approved scientific protocol.
- **CAMRI ds002868 1.0.1 covers nonhuman file validation only.** The [first complete validation report](CAMRI-VALIDATION.json) records 66 files, 32 images, zero errors and 644 warning instances per pass, plus rejection of the generated unreadable header. The validator used BIDS 1.11.2 for a dataset declaring 1.0.1. The local materialized SHA-256 commitment supplements legacy publisher MD5E keys. No independent publisher SHA-256 is claimed. The [toolchain receipt](BIDS-TOOLCHAIN.md) verifies a historical static audit. Its launch-file map, receipt identity, validator, wheel, runtime and schema references are cross-checked here. No current binary or installed schema is inspected.

The optional input is at most 16 KiB of UTF-8 JSON. Duplicate keys and nonfinite numbers fail. The full field set, types and values must match the reference after removing only `wallMillis` and `peakKiB` from each of the generated negative control and two full validator runs. These fields must still be present as a positive finite JSON floating-point value and a positive integer respectively, in the existing runner's format. A changed warning distribution, even with the same total, fails. Differences in whitespace or key order do not constitute a new observation.

## Public controls and limitations

Run `python -I -B tests/test_bids_receipt_review.py` from a trusted checkout. Generated controls exercise drift, malformed and mixed releases, detached report replacement, invalid metrics and attempts to change the scope or warning codes. For an explicit self-comparison use the preceding detached command with `REPORT="$PUBLIC/docs/CAMRI-VALIDATION.json"` and `REPORT_PIN=8f6f9e77e9f4264e43d8df854c41b8f0460f4e7848ef15b12642ddfd1fba613e`. This produced `identical-reference-bytes` in the public check. No restored private cache or independent operator execution was tested by that control.

To establish actual reproducibility after recovery, a separately authorized operator must follow the [CAMRI procedure](CAMRI-VALIDATION.md) on a verified restored source and runtime, retain the independent execution record and hand off its full aggregate. This report comparison cannot prove that execution happened. A CAMRI result cannot substitute for human EEG review or clear a processing job.
