# CHB-MIT signal benchmark, protocol 1

## Question and evidence boundary

Can a simple causal signal-change rule mark annotated intervals in whole scalp EEG files from people excluded from threshold selection? This is a retrospective, deliberately enriched engineering benchmark. It cannot establish clinical performance, seizure forecasting, alert safety, prospective utility, prevalence or performance on continuous unenriched monitoring. It is unsuitable for clinical decisions or a live alarm.

The protocol fixes file selection, exclusions, preprocessing, threshold and scoring before signal analysis. Existing summary annotations and their discrepancies were known. One file availability request timed out without returning signal bytes. No detector outputs, EDF waveforms or binary event annotations were inspected in preparing this protocol.

## Release and cohort

Use [Guttag J (2010), CHB-MIT Scalp EEG Database v1.0.0, PhysioNet](https://doi.org/10.13026/C2K01R), openly accessible under the [Open Data Commons Attribution License 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/). Credit [Shoeb (2009), MIT](https://hdl.handle.net/1721.1/54669) and [Pollard et al. (2026), PhysioNet](https://doi.org/10.1038/s44360-026-00096-z). This independent study implies no endorsement. Do not use patient profiles, attempt identification or publish individual traces, features, event coordinates, predictions or scores.

Use the [text audit](EVENT-REVIEW.md) and its pinned [reader](../scripts/chb_annotations.py). Require the published SHA-256 manifest digest `f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b`, both recording lists, all 24 summary files and the existing coverage checks. Use the distributed records rather than narrative totals.

1. Traverse the verified RECORDS list in its original order. Exclude files without a summary (10), without summary clocks (12), with inconsistent event numbering (1), with disagreement between summary event presence and RECORDS-WITH-SEIZURES (2), or with clock spans outside 600–14,400 seconds (14), in that order. Require exact agreement between positive summary paths and the manifest's binary annotation inventory. Case 24 contributes no timed files.
2. Canonicalize case chb21 to chb01 before any grouping or split, as documented by [the release](https://physionet.org/content/chbmit/1.0.0/). All other timed case codes represent one person each. Take the first eligible event-positive file and first eligible annotation-negative file per canonical person. Use every second of both files. Do not concatenate files, fill inter-file gaps or substitute another record after any failure.
3. Sort the 22 canonical codes by ascending SHA-256 bytes of the ASCII string `cerbro-chb-signal-v1|` followed by the canonical five-character case code. The first seven people form development and the remaining 15 form evaluation. All files from one person share the partition. No learned representation or prior patient-specific model is used.

| Selected cohort | People | Files | Summary clock seconds | Summary events |
|---|---:|---:|---:|---:|
| Development | 7 | 14 | 85,212 | 7 |
| Evaluation | 15 | 30 | 154,675 | 17 |
| Total | 22 | 44 | 239,887 | 24 |

These are eligibility checks before reading signals. Counts are neither observed monitoring time nor detector results. File selection uses reference status. Background files can still contain unannotated events. Never extrapolate rates to routine practice.

## Acquisition and timing

Transfer one selected file at a time, from the exact public release object only. Check the complete byte count and SHA-256 against the pinned index before processing. Allow bounded HTTP range retries for truncated responses. Use a private, automatically discarded temporary file for the current EDF only. No persistent raw cache. Aim for about 3 GB total transfer, a single CPU thread and under 350 MB process memory. Stream chunks and retain only small private per-file provenance and summary metrics for restart. Bind cache records to source, protocol, code and, when applicable, the frozen threshold. Refuse conflicts. A transfer failure, invalid digest, unrecognized format or incomplete required verification pauses the run. It never silently changes the sample.

Use the EDF record count and native sample lengths as the recording clock. Require continuous, complete one-second records, finite calibration, native 256 Hz and 16-bit little-endian EEG. Verify the payload size and duration independently. Report clock differences against the summary. A discrepancy over 60 seconds, a reference outside the recorded duration, or an unresolved format or event-timing inconsistency stops publication pending review. Never stretch a waveform or invent missing time.

Verify every selected positive file's matching `.edf.seizures` digest. Parse [WFDB MIT annotations](https://physionet.org/physiotools/wag/annot-5.htm), including long sample intervals. Require consecutive, ordered pairs of bracket markers with the same count as the text intervals. Require onset and offset agreement within one second of the integer summary. Report differences. Score the summary's whole-second half-open reference intervals. Require no binary annotation path for a selected negative file. Do not infer an annotation from a signal.

## Frozen detector

Use exactly the following bipolar derivations when present once in a file, after trimming whitespace and uppercasing.

```text
F7-T7  T7-P7  P7-O1  F8-T8  F3-C3  C3-P3  F4-C4  C4-P4
```

Ignore dummy, duplicated, unrelated and non-EEG channels. Require at least six usable named derivations per recording. Convert digital values to microvolts using the declared affine calibration. Count only selected, decoded EEG channel samples once. Distinguish recording time, signal-quality time and detector-ready time.

1. In each non-overlapping one-second window compute each selected channel's mean absolute adjacent-sample difference over 255 increments. Do not cross window boundaries. A channel-second is usable when its digital range is nonconstant, all values lie strictly inside the declared digital rails and the calibrated statistic is finite and positive. A signal-quality second has at least six usable channels.
2. The first 60 seconds of each file warm up the rule. At second index t ≥ 60, a usable channel needs at least 30 usable seconds in [t−60, t). Divide its statistic by the arithmetic mean over those usable past seconds. Exclude the current second and all future samples from the denominator. A detector-ready second needs six such ratios. Its score is the third largest ratio. Preserve the native time axis through unavailable seconds.
3. For each of the seven development background recordings require at least 300 ready seconds. Compute the nearest-rank 99.5th percentile, rank ceil(0.995 × n), starting at one. Freeze one threshold equal to the larger of 1.5 and the median of those seven values. Verify and lock the seven development contributions before scoring evaluation. No evaluation file, event label or development positive file can change the threshold. Process the development positives as an engineering check only. Never pool development results into evaluation.
4. Require three consecutive ready seconds at or above the threshold. Each qualifying third or subsequent consecutive second issues an alarm at its **end**, with no backdating. Hold the alarm for five seconds, clipped to file end. Merge overlapping or touching alarm intervals. Discard a zero-duration alarm at the endpoint. A non-ready or below-threshold second resets the consecutive counter. It does not retract an issued alarm. Reset all state at each file boundary.

## Scoring and controls

Use all decoded seconds of each evaluation file for the primary monitoring denominator. Count references during warm-up, poor signal and detector abstention even if missed. Report warm-up, non-ready and quality counts separately. No recorded interval is removed for poor detector behavior. Structural gaps, inter-file downtime and excluded records are outside observation. Report the summed number of full file seconds and fraction ready. Assess negative files separately for false alarms per recorded hour. They were deliberately sampled as background.

Within a file, traverse reference events chronologically. Match at most one unused alarm with positive overlap, choosing earliest end and then earliest onset. Touching boundaries do not overlap. Report matched, missed and false alarms, event sensitivity, mean sensitivity across people with events, precision, false alarms per observed hour and signed alarm onset minus reference onset among matches. Include median, range and count of early starts. A negative difference is an early overlap, not forecasting. Undefined ratios or latency summaries are null.

Estimate exploratory 95% percentile intervals using 10,000 paired resamples of the 15 evaluation people, drawing 15 people with replacement using NumPy PCG64 seed 189256. Keep each person's two files together. Compute the ratio of summed matches to summed events, mean participant sensitivity, and the ratio of summed false alarms to summed observed hours within each draw. Use linear quantiles. The intervals condition on the fixed threshold and selection. Few people, enriched sampling, annotation uncertainty and site-specific acquisition limit interpretation.

Cross-check counts and signed delays against the existing [independent JavaScript event scorer](../web/lib/event-review.mjs) on every evaluation file without saving input intervals. Cross-check a second implementation of the signal statistic and causal rule on deterministic windows and generated controls. Include tests for leakage, timing ties, short recordings, dropout, rail hits, invalid binary markers, interrupted acquisition, cache corruption and alarm boundaries. Publish only a complete aggregate with the frozen protocol identifier, software versions and explicit limitations. On incomplete coverage or disagreement, report the blocker and preserve private restart state.
