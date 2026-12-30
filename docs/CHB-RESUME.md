# Find outstanding CHB-MIT recordings after an interrupted batch

The [offline planner](../scripts/chb_resume.py) checks the [published coverage](CHB-EXTENSION-COVERAGE.json) against the original evaluation and sampling frame. With authorized private records, it can also recover the exact positions for the [bounded recording driver](../scripts/bounded_recordings.py). It cannot acquire a recording, issue an alarm or release an endpoint.

## Check the published stop

Run from the checkout root on Linux with Python 3.12 and NumPy 2.3.5.

```sh
python3 -I -B scripts/chb_resume.py
```

The December 29 stop accounts for 213 of 473 recordings. It includes the 30 original evaluation recordings once and excludes the 14 development recordings. All 15 people have both verified and outstanding files. The **260 outstanding recordings** have a total of 1,047,916 seconds on the source summary clocks. Those clocks do not establish observed or usable monitoring time.

| Endpoint | Remaining coverage requirement |
| --- | --- |
| Event sensitivity | 4 positive recordings containing 14 annotations |
| Alarm burden on files without events | 256 negative recordings |
| Overall alarm burden | All 260 recordings |

The study withholds all three estimates. The planner reports numbers of required recordings, with no estimate of their performance. A zero count would only indicate that the corresponding coverage requirement had been met. The original [release procedure](CHB-EXTENSION-RUN.md) still applies.

At most 12 original positions can fit in one bounded slice. Keeping positive and negative files in separate batches would require **at least 23 slices** at the published stop, one for four positives and at least 22 for the negatives. Already verified positions inside a slice occupy slots. Retries can also add work. The maximum new receipt payload for the 260 files is 1,064,960 bytes at the existing 4,096-byte cap. This excludes the temporary waveform, metadata, filesystem overhead, logs and working memory. The planner neither measures nor reserves capacity.

## Recover fixed positions privately

The public summary cannot identify missing positions or confirm that private receipts still exist. Never use the count of verified files as the next offset. On the authorized host, prepare the same three existing private directories from the [run guide](CHB-EXTENSION-RUN.md) and a fourth directory for plans. Use canonical absolute paths, distinct non-nested directories outside the checkout, the original pinned software and a fresh output filename. Keep the plan with the private study records.

```sh
set -eu
umask 077
: "${PRIVATE:?set the absolute private study directory}"
mkdir -m 700 -p "$PRIVATE/chb-plans"
python3 -I -B scripts/chb_resume.py --width 12 --private \
  "$PRIVATE/chb-text" "$PRIVATE/chb-signal" "$PRIVATE/chb-extension" \
  "$PRIVATE/chb-plans/resume-001.json"
```

The private command checks the method, the 44 original receipts, the locked threshold, the original aggregate and any additional study receipts. It acquires the extension directory lock and compares two complete snapshots before saving. A failure or discrepancy stops planning. The program refuses to overwrite an existing plan. It uses the original receipt format with a payload under `value` and a digest over that payload. The digest checks consistency and cannot authenticate its author.

The private `value.windows` list follows the frozen positive-first order. Each entry has a zero-based `begin`, a span `count` and the number `outstanding` within it. The first unverified position starts each slice. The planner extends only as far as the last unverified position within the width and stratum. It replays the driver's selection to ensure that every missing position appears exactly once. A width from 1 to 12 is permitted. A smaller width can reduce work between manual checks.

Review private failure logs and the [technical exclusion rules](CHB-COVERAGE-PLAN.md) before any acquisition. Every unscored position remains outstanding, including any unresolved montage problem. An entry cannot establish that a transfer is authorized or a retry is appropriate. Where approved, pass `begin` and `count` to the original bounded driver, which skips verified receipts and performs its own resource checks. Preserve the 900-second ceiling, separate memory-backed scratch and free-space checks. Rebuild the plan after any change to the receipts. Never publish private positions, receipt digests or incremental reports.

## Verification

On December 30, 2026, the public check reproduced the stored denominators. The [four tests](../tests/test_chb_resume.py) also exercised fixed windows across holes and at the stratum boundary, private storage, refusal to replace a plan and rejection of a changed snapshot. The private writer used generated controls. No private study receipts were available and no waveform was downloaded. The recording count has not advanced.

```sh
python3 -I -B tests/test_chb_resume.py
```

Source credit goes to Guttag J (2010), [CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R), PhysioNet, [ODC-By 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/). See the [original source acknowledgments](CHB-SIGNAL-PLAN.md). Research use only.
