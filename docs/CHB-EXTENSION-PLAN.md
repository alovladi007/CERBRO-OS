# Extending the CHB-MIT evaluation to the eligible recording frame

December 29, 2026 · Retrospective signal engineering

The [prior 30-file test](CHB-SIGNAL-RESULTS.md) was enriched for events, matching four of 17 and raising 29 false alarms. The [sampling analysis](CHB-ENRICHMENT-RESULTS.md) quantified that selection. Keep those results. This extension asks what is measurable when eligibility no longer depends on selecting one positive and one negative file per person.

## Freeze before further signal processing

Use Guttag J. (2010), [CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R), PhysioNet, ODC-By 1.0. Follow the [original source conditions and eligibility rules](CHB-SIGNAL-PLAN.md). Use only the 15 previously held-out people, with the repeat case linked to the original person. Retain every eligible file in the [text inventory](CHB-ENRICHMENT-PLAN.md). This fixes **473 files, 92 positive files, 381 negative files, 2,083,599 summary seconds and 128 annotated events**. There are no new participants. The original test results are known. This is an extension of the same retrospective evaluation.

Before a new waveform, verify all 44 previous receipts against the original method, source digests, software and threshold lock. Reproduce the complete published signal aggregate. Reuse the 30 evaluation receipts only once each. Keep the earlier 14 development receipts out of every evaluation denominator. Require the locked threshold 4.916757947135587, detector method digest `95bec1c6fc7fc979931d39e0f9184dfc3045d38ee8c4bcd62f0ffe6a26ad40e6` and unchanged scoring code. No model development, threshold calibration, post-hoc channel substitution or participant replacement.

## Acquisition and integrity

Fetch missing positive files before remaining negatives to allow a complete sensitivity analysis even if overall monitoring time is incomplete. Within each stratum, order each person's files by the ascending SHA-256 of the ASCII string `cerebro-chb-extend-1|` followed by the lowercase hexadecimal EDF digest. Visit people in the original split order, taking one file per person per round until none remain. Permit a small bounded number of concurrent transfers. Previously verified files may be skipped. Never choose files by a new measured outcome.

Use the pinned release only. Verify whole-object digests before the original signal and marker checks. Reject inconsistent range responses, mismatched clocks outside the original tolerance, incompatible headers and mismatched binary annotations. Do not retain new EDFs. Store per-file evidence outside Git in a dedicated private directory. A failed transfer remains missing and may be retried. Preserve unresolved method or source conflicts for adjudication. Fail the corresponding endpoint closed. Keep a coverage report at any stop.

Verify every newly scored file using the existing second event matcher. Check the scalar signal probes and the independent causal alarm state machine. Keep file boundaries, one-minute warm-up, unusable seconds and gaps. Report quality and usable time separately. Count every annotated event in a verified file, even when the detector cannot issue an alarm at that time. Re-reading the same data contributes no additional observations.

## Endpoints

1. Primary sensitivity is total matched events divided by 128. Issue this point estimate only with all 92 positive files verified. Report detected, missed and signed alarm-start minus annotated-start delays, including alarms already in progress. Show the separate 17 known events and the 111 additional events without calling them independent samples.
2. Primary alarm burden is unmatched alarms divided by total **observed EDF hours**, including warm-up and gaps in score availability within each eligible recording. Issue this point estimate only with all 473 files verified. Also show false alarms per hour on eligible files with no annotated event, only with all 381 negative files verified. File boundaries do not represent continuous observation between files.
3. For each available endpoint, resample the 15 whole participants 10,000 times using NumPy 2.3.5 default_rng seed 55291. Reuse the resampling indices across endpoints. Compare pooled ratios with the equal-person mean and give 2.5th and 97.5th percentiles for both. Check the bootstrap independently by participant counts. This conditions on one detector, one cohort and the selected eligibility rule. Do not extrapolate to excluded recordings or clinical monitoring.
4. Before complete coverage, report only denominators, observed counts and bounds. With M known matches and U annotated events in unverified files, sensitivity lies between M/128 and (M+U)/128. These are identification limits, not confidence limits. Never treat a missing file as a clean recording. Do not estimate whole-frame alarm burden from available hours alone.

No live alerts, diagnosis or clinical recommendation. Report the original selection effect, file exclusions, unresolved discrepancies and negative results. Publish only reviewed group aggregates and methods. Never publish individual timing, signal traces, patient codes, private receipts or identifiers.
