# Transfer of a cue schedule between Dreyer groups

In the [first cue study](DREYER-CUE-PLAN.md) a majority vote at the
same run and cue position in the other participants reached 67.70%
balanced accuracy. This exploratory follow-up asks whether that pattern
is specific to a study group. Freeze the following comparisons before
inspecting between-group results. Use only the already pinned event
collection, with the same six potential repeat records removed.

Use the global numbering in the [MOABB conversion](https://moabb.neurotechx.com/docs/generated/moabb.datasets.Dreyer2023B.html).
Use the first 60 candidate identifiers as group A and the remaining
21 as B. Keep the two directions separate. Fit the majority by run
number and within-run position on one group. Freeze the table and
evaluate every eligible event of the other group, predicting left on
ties. Show two controls fit on the same training group. The first
uses position alone across runs. The second uses only the run number.

Report the confusion table, pooled and equal-person balanced accuracy,
pooled accuracy, group sizes and event counts. Also show paired
corrections and losses for run plus position against position only.
Resample the held group as complete identifiers 10,000 times using
seed 20261221 for percentile intervals for pooled balanced accuracy
and its paired difference. These intervals condition on the training
group. Independently reproduce predictions and counts. Compare each
direction against its own control. Do not pool the directions or treat
them as independent replications.

A common acquisition schedule, session order or event coding could
explain transfer. The two groups follow a related protocol. This
tests an instruction schedule within one study family, without any
recording features or EEG classifier. Never release per-person records,
sequences, schedules or weights.
