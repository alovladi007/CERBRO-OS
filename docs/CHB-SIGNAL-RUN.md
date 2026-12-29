# Running the CHB-MIT engineering benchmark

This command-line study asks whether a fixed, causal signal-change rule overlaps annotated events in whole recordings. It uses a deliberately enriched, retrospective sample. It has no live alarm mode or medical use. Read the [frozen protocol](CHB-SIGNAL-PLAN.md) before interpreting any estimates. The published protocol commit is `81acf226309d85a66d91bac45409483ab5f23a4d`. The script checks the protocol bytes and the original [text reader](../scripts/chb_annotations.py) before selecting files.

Use only the public [CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R) from Guttag J. (2010), PhysioNet. The database is available under [ODC-By 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/). See [Shoeb (2009)](https://hdl.handle.net/1721.1/54669) and [Pollard et al. (2026)](https://doi.org/10.1038/s44360-026-00096-z). This independent use implies no endorsement. Respect the privacy of the participants. Do not attempt re-identification.

## Reviewing the public result in the app

Open **Research laboratories → Review seizure events** and find **Weak detection on an enriched sample**. The panel verifies the bundled aggregate digest and reconciles the file, event and exposure totals. It displays the [held-out results](CHB-SIGNAL-RESULTS.md) independently of local event files and the full-release text inventory. **Export public signal aggregate** saves the original JSON bytes, including their original numeric formatting. Check the output against the SHA-256 shown in the panel.

To compare against research targets, enter a minimum sensitivity in percent and a maximum number of false alarms per recorded hour. The app compares the unrounded estimates and the full reported intervals with each inclusive limit. A displayed value rounded to two or three decimal places can look equal to a target that the unrounded estimate misses. Changing these limits cannot change the frozen threshold, recalculate event times or establish clinical acceptability. The limits are local to the panel and never enter the export.

## Preparation

Use Linux with Python 3.12, NumPy and Node.js on the executable search path. The reviewed environment uses Python 3.12.16, NumPy 2.3.5 and Node.js 24.24.0. Use an unmodified checkout with LF line endings. The analysis binds receipts to the versions in use and to file digests. A controlled private volume outside the source tree is required. Keep it away from web roots, shared folders and synchronization services.

Run from the repository root. Set `PRIVATE` to an existing private directory. The first command that fetches data retrieves the release index and text metadata. The second retrieves the recordings, with a total transfer of several GB. Existing valid receipts skip completed recordings.

```sh
set -eu
umask 077
: "${PRIVATE:?choose a private directory outside the checkout}"
mkdir -p "$PRIVATE/chb-text" "$PRIVATE/chb-signal"
python scripts/chb_annotations.py "$PRIVATE/chb-text" --fetch
python scripts/chb_signal.py "$PRIVATE/chb-text" "$PRIVATE/chb-signal" --fetch
python scripts/chb_signal_report.py "$PRIVATE/chb-text" "$PRIVATE/chb-signal"
```

The final command reads only local inputs. It emits a JSON aggregate to standard output after all 44 records pass. Run it again to verify reproducibility. A nonzero exit status invalidates that attempt. To verify the receipts without emitting results, run the signal command without `--fetch`. Use `--fetch --limit 7` on a new cache to stop immediately after the seven calibration records and threshold lock. On restart the limit counts new receipts only.

## Data flow and recovery

1. The [selector](../scripts/chb_signal_source.py) authenticates the text release against the pinned manifest, verifies summary and annotation inventories and forms disjoint person groups. The returning case shares a canonical identifier with its earlier case.
2. The [transfer helper](../scripts/chb_signal_fetch.py) requests one public object at a time using HTTPS. It checks resumed byte offsets, declared lengths and the complete SHA-256. The official PhysioNet release and its public S3 archive are the only origins. Interrupted ranges can resume within a run. A failed or interrupted file is discarded when the process exits.
3. The [reader and detector](../scripts/chb_signal_detector.py) open the verified signal in an anonymous temporary file, decode 64 seconds at a time and retain window statistics only in memory. The calibration intercept cancels in differences. Digital subtraction uses 32-bit integers before applying the channel gain. A separate scalar reader checks all selected channels in the first second of every block. A second scorer checks history windows every 257 seconds and at the last eligible position. Independent trigger logic checks every alarm-occupancy second.
4. The [runner](../scripts/chb_signal.py) obtains an exclusive directory lock. It records seven background quantiles, writes a content-bound threshold lock, processes development positives, then scores both files per held-out person. A separate [Node.js process](../scripts/chb_signal_check.mjs) checks anonymized file intervals against the [event reviewer](../web/lib/event-review.mjs). Intervals pass through a pipe and never enter the receipts.
5. The [reporter](../scripts/chb_signal_report.py) verifies every receipt and the lock. It combines both evaluation files for each person before drawing 10,000 bootstrap replicates. The sampling order is the same SHA-256 order used for the split. Each evaluation person has one vote in the participant mean. Pooled sensitivity weights each event equally.

The private directory contains source-linked digests and per-file quality, timing and scoring summaries including signed offsets. Protect it even though it contains no waveforms. Do not publish individual receipts, logs or the threshold lock. The receipt checksum detects accidental corruption. It does not authenticate a writer with access to the directory. To independently reproduce the signal analysis, use a fresh directory and retrieve the public files again.

The downloader needs at least 288 MiB of free private disk space before starting a new recording. If a transfer fails, rerun the same command with the same source and environment. An unexpected format, duration discrepancy, annotation mismatch, inconsistent receipt, lock conflict or statistical cross-check failure requires investigation. Do not edit receipts or replace files with more convenient recordings. No partial aggregate is available.

## Reading the output

| Field | Meaning |
|---|---|
| `coverage` | All 44 recordings. Bytes count complete verified EDF objects. Samples count only decoded selected channels once. |
| `qualitySeconds` | At least six usable channels, including any such seconds during warm-up. |
| `readySeconds` | Six eligible ratios after warm-up. Together with warm-up and unready seconds after warm-up, these partition observed time. |
| `development.positiveOnly` | Engineering check on development positives. The background files contributed only to threshold estimation. |
| `evaluation` | Scores for held-out people, with every recorded second in the false-alarm rate denominator. Misses include events during unavailable detector time. |
| `evaluation.background` | Separate false-alarm rate for the selected negative files only. A missing reference does not establish absence of a physiological event. |
| `evaluation.latencySeconds` | Signed onset differences for matched intervals only. Early starts can be overlaps by chance. |
| `evaluation.uncertainty` | Approximate percentile intervals conditional on this particular sample, threshold and event labels. |
| `receiptSetSha256` | Integrity identifier for the complete private receipt set, excluding transport logs. |

The [generated controls](../tests/test_chb_signal.py) and [paired statistical checks](../tests/test_chb_signal_report.py) require no signal files. Supplying the optional text cache also tests the exact public selection.

```sh
CHB_ANNOTATIONS_DIR="$PRIVATE/chb-text" python -m unittest discover -s tests -p 'test_chb_signal*.py' -v
```

The [published result](CHB-SIGNAL-RESULTS.md) includes a digest-pinned [JSON aggregate](CHB-SIGNAL-RESULTS.json). The [release checks](../tests/test_chb_signal_release.py) reconcile the reported exposures, denominators, source and method digests without downloading signals. To also check the actual threshold inputs and independently recompute the paired bootstrap from the original private receipts, run the tests in the same software environment with both cache locations.

```sh
CHB_ANNOTATIONS_DIR="$PRIVATE/chb-text" CHB_SIGNAL_DIR="$PRIVATE/chb-signal" \
  python -m unittest discover -s tests -p 'test_chb_signal*.py' -v
```
