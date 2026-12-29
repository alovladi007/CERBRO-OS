# Prospective verification of a local EDF decoder

Can the range reader preserve native time and channel order through three record boundaries? Can the existing linear replay distinguish a deliberately exchanged pair of inputs from a one-frame delay, with stable output before and after these changes? Freeze this document publicly before running the new comparison on recordings. This is an engineering test of known changes to software configuration. It cannot establish actual wiring errors, device latency, sleep stage, treatment effects, participant identity or clinical performance.

## Fixed inputs and scope

Reuse the authorized local Sleep Telemetry cache from the [viewer plan](SLEEP-TELEMETRY-VIEWER-PLAN.md). Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/). This repeats measurements on an existing cohort. No acquisition, upload, training or new cohort credit.

Verify the public checksum index and regenerate the exact published Telemetry pair map. Require 44 distinct PSG and Hypnogram pairs with nights 1 and 2 under each of 22 study codes. Verify each source by streaming SHA-256 before decoding. Require matching start fields within each pair. Use no ratings, stage selection, quality filter or treatment labels. Only the published index is needed from the Cassette directory. Keep inputs private, outside the checkout and unchanged.

| Frozen reference | SHA-256 |
| --- | --- |
| Release checksum index | `1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf` |
| `scripts/sleep_viewer_pairs.py` | `d477c125136a8c416590a8a9471495e74982a7911ed8bda3e4660c723bcedb0a` |
| `web/lib/telemetry-pairs.mjs` | `06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1` |
| `web/lib/recording-replay.mjs` | `fd68f0f191ae80eaa9e7e5c5a96ed48a32e9ea4a89af1d7f696a69de2fa95aa0` |
| `docs/SLEEP-TELEMETRY-VIEWER-PLAN.md` | `8835a2931ad66bf937d8ed4f2f9e8d28944888cd53bfc86ec537ab92484aa6de` |

## Native sample comparison

In each mixed-rate PSG use the first three channels in original order, `EEG Fpz-Cz`, `EEG Pz-Oz` and `EOG horizontal`, each in µV (`uV`), 1,000 samples per ten-second record. Start at native frame **975** and take exactly **3,000** frames, zero-based half-open interval [975, 3975). This covers records 0 through 3, from 9,750 through 39,740 ms inclusive. The deliberately unaligned start exercises both partial and complete records. No padding, resampling, filtering, alignment search or alternate segment.

Run the browser module under Node using bounded local file slices. Compare its selected labels, units, sampling metadata, record bounds and every returned value to a separate Python standard-library parser. Index signed little-endian int16 data from channel blocks within records, with the stride including all channels and their individual counts. Require exact equality of these sequences using private little-endian byte digests.

- Elapsed milliseconds from frame zero, 10 times the absolute native frame number.
- Calibrated binary64 in frame then channel order. Per channel use `pmin + (digital - dmin) * ((pmax - pmin) / (dmax - dmin))` with the declared endpoints.
- Native int16 in that order, recovered from the returned physical values by inverse calibration and nearest-integer rounding. Require distance below 0.000001 digital counts from that integer.

The expected denominator is 132,000 timestamp checks across recordings counted once per frame and 396,000 channel values, including 132,000 from EOG. A second read of the same range must reproduce the first read. Keep individual hashes and all samples private.

## Deliberate changes and controls

Use the unchanged `replayRecording` and an independent Python calculation. The baseline is the ordered linear combination with weights **[1, −0.5, 0.25]**, zero sample delay. Apply changes only to the candidate configuration in memory. Failure means an absolute output difference **strictly greater than 1 µV**. Report runs of consecutive failures by inclusive window indices and elapsed milliseconds. Use no fitted parameters or threshold adjustment.

| Comparison in sequence | Reference | Candidate | Compared frames per recording |
| --- | --- | --- | ---: |
| Sham | Baseline | Identical parameters under a second version | 3,000 |
| Exchange | Baseline | [−0.5, 1, 0.25], zero delay | 3,000 |
| Delay | Baseline | Baseline weights, one frame earlier | 2,999 |
| Direct contrast | Exchange | Delay | 2,999 |
| Restore | Baseline | Restore baseline parameters on a fresh read | 3,000 |

The exchange is algebraically equivalent to swapping the two EEG inputs after calibration. The delay is causal, 10 ms. Skip frame 0 exactly when either configuration is delayed. Compare all five replays for exact warm-up, comparison count, failure count, pass flag, contiguous interval boundaries, peak and earliest maximum timestamp. Require RMS agreement within 1e−12 µV plus 1e−12 times the absolute Python result. Sham and restore must agree exactly with baseline with zero failures.

For classification use only the common support of frames 1 through 2,999. For each perturbation count a **miss** when it never differs from baseline above tolerance there. Of the remaining cases count an **ambiguous** change if the direct contrast never exceeds tolerance. Count the rest as **distinguishable**. Report these three mutually exclusive counts for each change, the number of nights with both distinguishable and the number of study codes with both distinguishable on both nights. Also sum the compared frames, failed frames and failure intervals per comparison using its full support in the table. A failed frame under an injected change can be the intended response. Preserve every miss or ambiguous case in the denominator and describe any shortfall from 44 nights and 22 codes. Make no population extrapolation from paired nights.

## Execution and stopping

Use only generated fixtures first, including unequal channel calibration and rates, wrong order or timing, truncated input, flat or indistinguishable signals and boundary failures. Then an authorized operator may run offline on one CPU using Python 3.12 and Node 24, one pair at a time, with less than 250 MiB resident memory as the target. Bind the plan, source pins, new reader, verification code and runtime versions in the aggregate. Repeat in a fresh process and compare exact aggregate bytes. The repeated run counts once. Running browser code under Node tests the algorithm. Interactive browser behavior requires separate qualification.

Stop and retain the first private failure on any missing or changed input, unsupported layout, reader or arithmetic disagreement, failed negative control, incomplete coverage or irreproducible aggregate. No substitutions, tuning or silent exclusions. Report incomplete verification in that case. A measured miss or ambiguity with correct arithmetic is a result to disclose. Only a reviewed group aggregate and code may leave the private run. Exclude paths, file and study identifiers, header text, per-recording measurements, intermediate hashes, samples and failure locations from the report.
