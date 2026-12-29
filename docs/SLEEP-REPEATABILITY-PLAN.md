# Does the same sleep classifier agree equally well on two recordings?

This is a secondary, descriptive study of the [existing Telemetry transfer](SLEEP-TELEMETRY-PLAN.md). The pooled accuracy, stage errors and [checkpoint reload results](SLEEP-CHECKPOINT-RESULTS.md) are known. Freeze this document publicly before computing the new paired estimates. Keep every original outcome and denominator intact.

**Question.** How far apart are two night-specific agreement rates under the same combined EEG and horizontal EOG checkpoint? Are agreement rates closer for the same study code than for mismatched codes? The unit is one pair of recordings. Agreement means matching the historical technician stage. This is a property of scores on retained epochs in these recordings. It cannot establish instrument reliability, physiology, treatment effects, forecasting performance or clinical utility.

## Replay and pairing gates

Use only the existing authorized Sleep Cassette development feature cache, release index and Sleep Telemetry cache outside the repository. Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, ODC Attribution 1.0. No acquisition, matching across studies by identity, intervention metadata or model selection. Pin these SHA-256 values.

| Artifact | SHA-256 |
| --- | --- |
| [Original checkpoint plan](SLEEP-CHECKPOINT-PLAN.md) | `c66a66314b137cb33939cadcd0cddee2ecceb8cf3225ea2f7a1144d02b0f7c36` |
| Its 20-file manifest | `ab7df72e9f72afa846b17bed1630c4163b5e7d9771de5449e9bae460a7a9b5a1` |
| [Checkpoint operator](../scripts/sleep_checkpoint.py) | `8380ba9a31e7b8af6a66c0eb5ccfea604946841c916f5ce8e6216e795a46748c` |
| [Scalar reader](../scripts/sleep_checkpoint_scalar.py) | `0903f44781158d339642817739e259aecd4f11e8ec38fb0226e97b676121d6aa` |
| [Original aggregate](SLEEP-CHECKPOINT-RESULTS.json) | `51f1213bc13dc354c764b1f7ee0b16a3962c7e6aa58a35f0bea838e26f6b5256` |
| Temporary checkpoint | `5ef4f420f46ab58da51dd441dda4e34422a3a91d599e8238600d3e8d46800e82` |

1. Reuse the original private-directory, metadata, index, digest, feature, clock, calibration, stage, exclusion, model and two-implementation gates, including 394 distinct indexed files. Verify pre/post inputs. Refit unchanged normal and QR solutions on exactly 408,916 epochs from 153 nights of 78 Cassette participants. Use the same anonymous temporary checkpoint, verify its fingerprint before Telemetry scoring, then reload. Never release weights.
2. Require exactly 44 unique Telemetry keys matching `ST7[0-9]{2}[12]J`, one slot 1 and one slot 2 per five-character study code. Use lexicographic code order and within each code read slot 1 then slot 2, taken from the sixth key character. Require matched PSG and annotation digest pairs. Check the explicit key for each single-record reader invocation. Its temporary row ordinal is local to that call and cannot identify the participant. Stop on duplicates, missing or reordered slots. Neither slot carries a treatment interpretation. Never assign exposures, infer order effects, report slot scores separately or compare intervention conditions.
3. Stream one recording at a time. Require 45,446 complete epochs, 2,672 unknown, 83 movement and 2,856 amplitude exclusions, 430 trailing seconds and 39,835 retained decisions, identical across the original and reloaded implementations. Reconstruct the complete original receipt byte for byte including full and sleep-context confusion matrices, 30,185 full and 30,094 context agreements, and the numerical spread gate. Check each full matrix independently from reloaded scalar decisions against the direct tally. Keep only the 44 full five-by-five count matrices for the new analysis. Every recording needs at least one retained epoch. Stop on any discrepancy.

## Paired comparison

For code i and slot s compute A(i,s) = correct retained epochs divided by all retained epochs on that recording. No sleep-context filter or timing alignment across recordings. For all 22 × 22 ordered pairs compute d(i,j) = |A(i,1) − A(j,2)|.

- **Matched gap W** is the mean of the 22 diagonal distances, giving each person one vote.
- **Mismatched reference C** is the mean of all 462 off-diagonal distances. Every recording contributes 21 times. This breaks the pairing without changing either slot's marginal scores.
- **Primary contrast D = C − W** in percentage points. A positive value describes smaller gaps within study codes. Report all three values in either direction. Verify invariance under swapping the two slots globally. The mismatches share observations and do not supply 462 independent observations or a randomization test.

For deletion sensitivity remove one complete code in turn and recompute the primary contrast on 21 codes and 420 mismatches. Release only its minimum and maximum and the counts positive, zero and negative. Use exact rational arithmetic for sign and zero. No individual deletion, score, matrix, code or rank is released.

## Sensitivity to reference-stage mix

Repeat with a fixed equal weight of one fifth for each of W, 1, 2, 3+4 and R. Compute each supported stage recall from that night's technician row. A stage is supported if its row sum is positive. For an absent stage use the entire [0, 1] range. Divide the sum of observed recalls by five for the lower score L. Add the number of absent stages divided by five to get U. Never drop a recording or renormalize the supported stages. Report supported night-stage slots out of 220 and stages supported on both nights out of 110 paired slots, with no per-stage or individual breakdown.

For each pair of score intervals [L₁,U₁] and [L₂,U₂], bound the distance below by max(0, L₁−U₂, L₂−U₁) and above by max(U₁−L₂, U₂−L₁). Average endpoints over matched and mismatched pairs as above. Bound D by C lower minus W upper and C upper minus W lower. Shared recordings can make these bounds conservative. They represent missing stage support. Even a supported stage with few epochs has noisy recall. This sensitivity cannot remove all recording-condition differences.

## Uncertainty, validation and stops

Use NumPy `default_rng(823)` to draw 10,000 ordered vectors of 22 independent integer indices in [0,22), with replacement, in row-major order using int64. Resample intact two-recording codes and share every vector across endpoints. For multiplicities m, matched weights are mᵢ/22. Mismatched weights are mᵢmⱼ divided by the sum of mᵢmⱼ over i ≠ j. Copies of the same original code must never enter the mismatched reference. Stop on any draw with fewer than two distinct codes. Verify every weighted result against explicit indexing with the same exclusion. Use bounded batches.

Report NumPy linear 2.5th and 97.5th percentiles for W, C, D and separately each stage-standardized bound endpoint. Check observed means against exact fraction arithmetic and bootstrap implementations to absolute tolerance 1e−12 on the proportion scale. Report in percentage points. These intervals summarize variation under person resampling conditional on this checkpoint, cohort, ratings and original exclusions. They do not give simultaneous coverage or a confidence set for unsupported stages. No pass threshold or population test. Two nights cannot separate scoring variation, recording duration, condition differences and stable personal characteristics. Digest screening cannot rule out identity overlap across releases.

Before any private run, test generated controls including identical and reversed pairing patterns, zero variation, unequal epoch counts, absent stages, duplicated resampling indices, malformed matrices and incomplete or reordered slots. Use Linux CPython 3.12, NumPy 2.3.5, SciPy 1.17.0, one numerical thread, offline, peak RSS below 256 MiB. Require unchanged source, plan and operator hashes, two fresh serial processes and identical aggregate bytes. A failed check or interrupted run supplies no releasable candidate. Record failed attempts and any procedural changes. Publish group summaries, source commitments and limitations only.
