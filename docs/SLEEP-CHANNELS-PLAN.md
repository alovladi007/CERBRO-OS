# Paired sensitivity to adding EOG across two classifiers

This exploratory follow-up is specified after the [forest](SLEEP-FOREST-PAIRS.md)
and [linear](SLEEP-LINEAR-RESULTS.md) full results and the
[linear stage results](SLEEP-LINEAR-STAGES-RESULTS.md) were seen.
The overall differences of point estimates are already calculable.
The new questions concern joint uncertainty and stage-specific differences.

Use all three original scopes. The main comparison uses every epoch.
Compare the change in accuracy from EEG to EEG plus EOG in the forest
with the corresponding change in the linear model. Subtract the linear
change from the forest change on the same people. Include both pooled
and equal-person differences, with the latter primary. A positive result
means a larger incremental gain for forests. Neither model's absolute
accuracy follows from this comparison.

Secondary comparisons cover the five reference stages in full recordings,
then wake inside and outside the reference-dependent context. Within
each reference stage include only people with that stage. Recover the
forest recall changes including intervals for those same strata.
Before aggregation, verify both published reports, all fold assignments,
the ordered feature commitment and agreement of every person's support
by stage and scope. Require matching denominators, a common ranking of
people, and no new exclusions.

Resample people jointly across all four methods with both nights kept
together, 10,000 draws using seed 818. Use percentile 95% intervals for
the paired differences. Check direct paired indexing against multiplicity
weights. Report every planned comparison, with no multiple-testing
adjustment. Interpret the results conditionally on the existing fits,
with no claim of a biological mechanism, independent replication or
general clinical benefit. Keep all per-person arrays in process memory.
