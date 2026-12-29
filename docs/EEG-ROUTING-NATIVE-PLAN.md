# Amendment for the nonconcurrent EEG control

## Original run stopped

The [original routing comparison](EEG-ROUTING-REPEAT-PLAN.md), published as `9f8b0e5be6de1c91abcbebce7e0f8571f68ba5ce`, required matching native sample rates and all 109 participants. On December 29, 2026 the batch stopped with `Native rate mismatch`. It wrote zero report bytes. No partial scores, participant outcomes or assignments were inspected or taken forward. The full original screen is **not evaluable**. Its unchanged [implementation](../scripts/routing_repeat.py) remains available.

The completed 1,526-file native-rate inventory explains why. For 106 people all 14 runs have 160 Hz clocks. The other three have 160 Hz in runs 01 and 02 and 128 Hz in all 12 task runs. This accounts for all 36 lower-rate files. Comparing the same number of unmodified baseline and task samples would cover different lengths of time.

## One change before the new run

Use run **07**, a separate actual movement recording, for the nonconcurrent negative control and single-channel substitution **for all 109 people**. It is the first repeated left or right movement run following run 03. Run 08 remains the primary task and run 03 remains the repetition. This changes the negative-control task from rest to movement. In the repetition, both recordings are drawn from the same movement task. Dependence and repeated task structure may make the nonconcurrent control harder. Interpret it separately from any baseline control. Do not filter, resample, drop participants, replace failed donors or select among several outcomes.

Before comparing any more cases, verify the manifest and all 327 distinct source digests for runs 03, 07 and 08. Require valid 36-second intervals and native-rate concordance within each person. Require 106 synchronized trios at 160 Hz and three at 128 Hz. Reject any mismatch. Include the counts and a reference to this amendment in the report.

Recompute all conditions from scratch after this amendment is published. Keep the original implementation of the two comparison rules, perturbations, gate, participant resampling, fixed seeds and primary endpoint. Reproduce every assignment or abstention with both implementations. Do not count the previous partial processing again. Publish the result as an **amended retrospective engineering comparison** whether it passes or fails. The original absolute-margin rule remains the default. No physical qualification follows.

Use the [same source attribution and terms](EEG-RELIABILITY.md#source-credit). This study reuses recordings in the full audit. It adds no participants.
