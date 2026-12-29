# Which rated epochs did the Sleep Telemetry amplitude gate remove?

This secondary audit asks how the fixed signal gate changes the mix of reference stages, which channels fail together and whether coverage losses recur for the same people. The [transfer](SLEEP-TELEMETRY-PLAN.md), [reader](SLEEP-TELEMETRY-VIEWER.md), [checkpoint](SLEEP-CHECKPOINT-RESULTS.md) and [repeatability](SLEEP-REPEATABILITY-RESULTS.md) results are known. Freeze this plan before measuring the new breakdown. Keep the original eligibility rules and results intact. No fitting, classification of excluded epochs, treatment information, threshold search or additional acquisition.

Use the authorized offline cache of Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, ODC Attribution 1.0. This is coverage of historical technician labels under one engineering rule. A low or high span alone cannot establish artifact, physiology, recording quality, device malfunction or clinical usefulness.

## Public sources and eligibility

Pin the 13 files below in ASCII order. SHA-256 of the concatenated lowercase file SHA-256, two ASCII spaces, relative path and LF for each entry must be `262cff000c68ee093b2a623872a02a4978ac2bd2441b5913573c6b90ec73a507`. Import only the verified file and pairing helpers from the project. The original feature and model routines are references only.

```text
docs/SLEEP-CASSETTE-PROTOCOL.md
docs/SLEEP-CHECKPOINT-RESULTS.json
docs/SLEEP-REPEATABILITY-RESULTS.json
docs/SLEEP-TELEMETRY-PLAN.md
docs/SLEEP-TELEMETRY-VIEWER.json
scripts/sleep_cassette.py
scripts/sleep_overlap.py
scripts/sleep_telemetry.py
scripts/sleep_viewer_pairs.py
scripts/verify_edf_decoder.py
scripts/verify_telemetry_viewer.py
web/lib/sleep-telemetry-evidence.mjs
web/lib/telemetry-pairs.mjs
```

Read only the release checksum index from the private Cassette directory and all 44 PSG and hypnogram pairs from the separate Telemetry directory. Require the original index SHA-256 `1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf`. Verify the published sorted pair map, 394 distinct indexed digests, 22 Telemetry study codes, one recording per slot 1 and 2 per code and matching pairs using the pinned helpers. Order the groups lexicographically by their two digest pairs, preserving slot order within each group. Never interpret slot direction or report slot-specific outcomes. Require canonical private directories outside the repository, owner-only access, distinct regular unlinked inputs, stable file metadata and SHA-256 verification of both members before reading each pair.

## Fixed denominator and channel accounting

1. Require matching start fields, complete files, ten-second PSG records, a valid 16-bit EDF layout and the first three channels in order, EEG Fpz-Cz, EEG Pz-Oz and EOG horizontal. Each must have 1,000 samples per record in uV, finite physical calibration and increasing physical and digital endpoints. Use all channel widths for the record stride. Group three consecutive records within each selected channel. Count remaining seconds separately. No padding, filtering, context selection, spectral analysis or prediction.
2. Parse the one-channel EDF+C hypnogram with zero origin, nonoverlapping positive durations and 30-second grid. Match the frozen label order W, 1, 2, 3+4, R over all complete epochs. Uncovered and unknown intervals remain unknown, movement is separate. Clip at the complete recording boundary. Check assignment against a second interval lookup. Exclude unknown and movement first. **Rated** means a historical stage was available, whether the span check passes or fails.
3. For each complete epoch calculate channel peak-to-peak spans from 3,000 calibrated samples. Use binary64 digital × scale + offset, scale = (physical max − min)/(digital max − min), offset = physical min − digital min × scale. Low means strictly below 1 − 1e−9 µV and high means strictly above 1000 + 1e−9 µV. Either threshold itself passes. Check all spans independently using widened integer extrema times the scale, with absolute agreement to 1e−9 µV and exact low/pass/high decisions.
4. Tabulate all eight masks of failed channels, bit values 1, 2 and 4 in channel order. Report low/high channel marginals and masks separately on all complete epochs and the rated subset. Also summarize EEG only, EOG only and co-failure among rated epochs. Verify against direct Boolean counts and the full 27 combinations of low/pass/high states. Multiple channels can fail one epoch. Only nonzero masks on rated epochs are historical amplitude exclusions.
5. Require 45,446 complete epochs, 430 trailing seconds, 2,672 unknown, 83 movement, 42,691 rated, 2,856 rejected by span and 39,835 retained. Reconcile the original viewer and checkpoint records and retained stage supports [3173, 3387, 19597, 6376, 7302]. Require both nights with rated and retained support per person, 219 supported retained recording-stage cells, 109 stages supported on both nights across person-stage cells and positive retained support for all five stages after pooling nights within each person. Stop on any mismatch.

## Coverage and recurrence

For each stage publish pooled rated, excluded and retained counts, loss fraction and shares of rated and retained epochs. The primary descriptive measure of composition change is total variation, half the sum of absolute differences between those two five-stage distributions. Keep the original complete and rated denominators visible.

For each person and slot let r be rejected rated epochs divided by all rated epochs that night. Report counts of people with any rejected epochs on both, exactly one or neither night. To distinguish a trace loss from sustained loss, average the smaller of the two fractions within each person. Compare that average with the mean of min(rᵢ₁,rⱼ₂) across all 462 ordered links between different study codes i and j. Positive matched minus mismatched indicates a larger recurring loss within codes. This measures a shared amount of coverage loss, never time-aligned events. The mismatched links reuse the 44 recordings.

Use 10,000 paired whole-code bootstrap draws with NumPy `default_rng(824)` generating 22 int64 indices per draw in row-major order. Share draws for total variation, pooled overall and per-stage rated losses, the two recurrence means and their difference. Use multiplicity-weighted pooled counts and means. Mismatched weights are mᵢmⱼ for i ≠ j, normalized by their sum. Never include copies of the same code as different people. Verify by direct indexing on each draw within 1e−12 on the fraction scale. Stop on zero denominators or fewer than two distinct codes. Report linear 2.5th and 97.5th percentiles, with no multiplicity adjustment or independence claim about repeated epochs. No hypothesis tests.

## What could be inferred about agreement if excluded ratings counted?

Use only the original full-recording paired correctness and stage confusion tables for EEG plus EOG versus EEG. Check stage counts, paired margins, prior pooled gain, equal-person support and published provenance. Stop if any margins disagree. The observed comparisons stay restricted to retained epochs.

- By stage and pooled, let N be retained support, E excluded rated support and T = N + E. For each classifier with H retained correct decisions, the hypothetical fraction correct over all rated epochs lies between H/T and (H+E)/T. For the gain with C retained corrections and L retained losses, use (C−L−E)/T to (C−L+E)/T. Report the net deficit on excluded epochs needed to cancel the pooled retained gain. There is no label-based accuracy denominator for unknown or movement intervals.
- Also bound the published **equal-person** gain. Pool both slots within each code i. Let Nᵢ, Eᵢ and Tᵢ be its supports, gᵢ its unavailable net count of retained corrections minus losses, and μ the released mean of gᵢ/Nᵢ. For λ = 0 and 1, independently bound the reweighted retained term using the identity below. Allow ±1e−12 in μ to accommodate published floating-point arithmetic.

  mean(gᵢ/Tᵢ) = λμ + mean[(1/Tᵢ − λ/Nᵢ) gᵢ].

  Within each stage, use that person’s retained stage count as capacity. Maximize the weighted net by allocating the fixed number of corrections to the largest weights and losses to the smallest. Reverse for the minimum. The two allocations occupy disjoint positions, with ties broken by ordered group index. Verify integer-capacity allocation against an explicit sorted list of repeated weights. Sum over stages, divide by 22, add the corresponding λμ term and intersect the two intervals. Widen by ±mean(Eᵢ/Tᵢ) for the unknown contribution and intersect with [−1,1]. Use rational arithmetic for these allocations. Require feasible support and a nonempty intersection.

These are worst/best **outer bounds** for hypothetical decisions. The equal-person extremes relax some joint constraints and need not be attainable. No excluded prediction, individual correction allocation or actual score after relaxing the gate can be recovered. The bounds have no confidence level. Do not bootstrap them with unavailable individual outcomes.

## Execution and stopping

Test generated controls first, including boundary spans, integer extremes, mixed record widths, clipping and missing labels, malformed inputs, repeat draws, missing stages, impossible margins and exhaustive small allocations. Use Linux CPython 3.12 with NumPy 2.3.5, one numerical thread, streaming local reads and peak resident memory below 160 MiB. Require stable input and code commitments, two fresh serial processes with successful exits and byte-identical aggregate JSON. Stop on any integrity, support, arithmetic, runtime or memory failure. Publish only cohort summaries, stage totals, channel counts, provenance, bounds and limitations. No person, night or treatment detail, raw value, label sequence, per-file hash or model output may be released.
