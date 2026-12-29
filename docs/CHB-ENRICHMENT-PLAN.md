# CHB-MIT event enrichment and unobserved performance

## Question

How much of the annotated event density in the [existing benchmark](CHB-SIGNAL-RESULTS.md) comes from requiring a positive file per person? Which performance claims about the remaining eligible records follow from the observed detector results alone?

This secondary audit is specified after seeing the benchmark and the [full text audit](EVENT-REVIEW.md). The selected 15 people contributed 17 events and 154,675 seconds. The detector matched four events, missed 13 and produced 29 false alarms among 33 alarms. No new full-frame contrasts, random-pair distributions or bounds were computed before this protocol. This is a finite-inventory analysis, with no new waveforms, no new training and no independent validation cohort.

## Inventory and exclusions

Use only the existing private text cache for Guttag J. (2010), [CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R), PhysioNet, [ODC-By 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/), and the public signal aggregate. Credit [Shoeb 2009](https://hdl.handle.net/1721.1/54669) and [Pollard et al. 2026](https://doi.org/10.1038/s44360-026-00096-z). No personal profiles, development outcomes, signal receipts, sealed holdouts or other studies enter this analysis.

Verify the [original selection](CHB-SIGNAL-PLAN.md), manifest, both lists, summaries and complete signal aggregate. Use the same ordered exclusions and repeat-person mapping before grouping. Reconstruct the same split and confirm both selected paths for each person. Analyze every eligible file of the 15 evaluation people. Reject drift in coverage, identity linkage, timing or aggregate counts. Never publish individual rows or file paths. A summary clock is an inventory duration. Only the selected recordings have verified decoded durations here.

| Input | Required SHA-256 |
|---|---|
| Release manifest | `f1698efeb9fef887e55cedf6eda13386d9a888db663aec48b2aa194b7b753d2b` |
| Original selector | `c0d4c8ed6119a02c291f2eb9041114d564283f7f07dce03b9830179c0535eb53` |
| Original benchmark JSON | `f35bc44c74a97342012e424d76b512989073bfc636d9fa87503b68c7d54ca976` |

## Primary contrast and decomposition

For each design divide summed expected event counts by summed expected hours. The primary contrast is actual benchmark minus full eligible inventory, in annotated events per file-clock hour. Also report their ratio and the fraction of eligible files, hours and events observed. The two hypothetical designs use exact within-person expectations. They do not reassign detector outcomes or average ratios.

1. All eligible files from the 15 people.
2. Two distinct eligible files uniformly sampled without replacement per person, regardless of event status.
3. One uniformly sampled positive and one uniformly sampled negative file per person.
4. The first eligible positive and negative in published recording-list order, as actually selected.

Attribute successive differences in that order to equal file allocation, positive/negative pairing and first-file selection. Verify they sum to the primary contrast. The decomposition depends on the order. Compare closed-form expectations to exhaustive pair enumeration. For both random designs convolve exact per-person event-count distributions assuming independent draws between people. Report the median, 2.5th and 97.5th inverse-CDF quantiles, support and probability of at least the observed total count. This is a design comparison, with no randomization-based significance claim for the deterministic benchmark.

For sensitivity to the participant mix, draw 15 people with replacement 10,000 times in original split order using NumPy PCG64 seed 358917. Use identical draws for all designs, retaining every file and expectation for the sampled person. Compute linear 95% percentile intervals for the four rates, the difference, the rate ratio and all three components. Check direct indexing against multiplicity weights. These intervals describe resampling of this small selected group. The inventory itself is fixed.

## What is unobserved

Condition on the recorded event lists and assume, solely for this calculation, that all other eligible files decode to their listed durations. Never treat unsampled files as reviewed negatives. Give conservative outer bounds for pooled sensitivity, precision and false alarms per recorded hour while leaving existing results fixed.

The frozen rule's earliest positive-duration alarm starts at second 63. Merging touching five-second alarms requires successive distinct starts at least six seconds apart. A file of T integer seconds admits at most max(0, 1 + floor((T − 64) / 6)) alarms. Unreviewed matches cannot exceed this cap or the number of reference intervals ending after second 63. Sum the caps file by file. Use zero through that maximum for additional matches and zero through the alarm cap for additional false alarms. Bound each metric separately, respecting one-to-one matching. These extreme scenarios need not be jointly attainable or plausible. They are not statistical intervals. Do not project a corrected detector performance, prevalence, real-world alert rate or clinical use.
