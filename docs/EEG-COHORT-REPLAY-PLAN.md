# Separate offline scoring of verified EEG cohorts

This is a storage and scheduling amendment to the [Python 3.12 rebuild](EEG-DEVELOPMENT-REBUILD-PLAN.md). It was written while training was in progress, before any evaluation recordings were opened for this rebuild. The historical aggregate outcomes are known. The [original scientific protocol](EEG-ENCODER-PROTOCOL.md), subject assignments, feature definitions, training, model selection, sample sizes, baselines, thresholds, random starts and resampling remain fixed.

## Why separate the cohorts

The original scoring command requires three complete studies to coexist locally. The private development and source caches are present. The external MAT files exceed the available storage. Running the computations independently allows the operator to verify a complete cohort on an authorized host and report the availability of the others without making incomplete estimates. No data transfer is part of this operator. Select cohorts on availability alone. Retain all failures. Report every available study, including unfavorable comparisons. No new participants or external sites are introduced.

## Gate before test data

1. Freeze all 100 fits and ten pairs per fold. Run the [join and complete replay](EEG-DEVELOPMENT-REBUILD.md) twice in separate processes and require identical receipts. Every selected loss must pass both independent readers. Verify the earlier pre-cue rehearsal. Bind the scoring operator to the exact implementation and development receipt.
2. Before opening the cohort, repeat the fitted-state and two loss checks against the joined copy, verify its private file-set digest against those receipts, and require its training and validation metadata. Use the frozen CPU environment. Never read a checkpoint from an external model package or untrusted operator.
3. Use the [reproduced December 24 reference files](EEG-ENCODER-RESULTS.md#reference-file-replay). Require the exact fingerprints, reference protocol, spatial confusion matrices, spatial accuracy, per-class totals and expected participant and trial counts. Any discrepancy stops that cohort. Keep the original sources and both publications unchanged.

## Complete cohorts

| Study | Prespecified files | Participants | Eligible trials |
| --- | ---: | ---: | ---: |
| PhysioNet EEGMMIDB | 327 imagery recordings across training and test | 43 held out | 1,918 |
| BNCI 001-2014 Graz | 18 MAT files | 9 | 2,346 |
| Cho 2017 | 52 checked reductions | 50 | 9,676 |

Use the original verified PhysioNet source for fitting the spatial comparator. Align source participants bijectively by the exact ordered features. Use the original Graz day pairing and Cho subject and amplitude rules, including exclusions. Align every feature sequence and label before scoring in original 128-trial batch order. Never replace a missing subject or count a source result as external validation.

Reuse the unmodified prediction, summary and same-trial verification procedures. Check all 50 probabilities per trial and window. Report participant-mean balanced accuracy, confusion matrices, ten five-fold start summaries and paired post-minus-pre and post-minus-spatial changes using the original 10,000 participant resamples at seed 742. Independently verify probability thresholds by precise sums and intervals by bootstrap frequency weights. Require two identical offline executions per reported cohort. Report process cost separately from scientific output. Keep all individual rows and tensors in private memory. No aggregate result for a failed, partial or inconsistent cohort.

A cohort-specific receipt is distinct from the original combined 397-file report. Do not prepare a combined report by inserting historical numbers in place of missing cohorts. A separately repeated comparison on the same source cannot establish deployment suitability, decoding of voluntary intent or clinical performance.
