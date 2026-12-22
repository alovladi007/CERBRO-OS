# Which reference stages drive the linear sleep result?

Freeze this analysis after seeing the [linear study](SLEEP-LINEAR-RESULTS.md)
aggregate stage totals. Its largest net gain was in stage 2. The full
recording and context results for wake had different signs. No
person-level stage intervals have been examined. These are exploratory
estimates for fixed fits, without multiplicity-adjusted tests.

Rebuild the original linear models from the same pinned feature inventory.
Require all published aggregate comparisons and stage margins to reproduce
before export. Use only the paired EEG to combined comparison. Restrict
each analysis to epochs with the given reference stage. Compute the
difference in recall as corrections minus losses over retained reference
epochs. For full recordings evaluate all five stages separately. For wake
also evaluate the reference sleep context and its complement. The other
four stages lie entirely within context. Never add or average intervals
across subsets.

Report the pooled difference, the mean difference across people with
support and each denominator. Combine both nights within person before
resampling. For each row, draw all contributing people with replacement
10,000 times using seed 818. Estimate percentile intervals on both scales.
Check paired correctness counts independently from the two confusion
matrices, and check multiplicity-weighted bootstrap summaries against
direct participant indexing. Include only group counts and intervals.

The analyses share people. A stage-specific change cannot establish
clinical importance or generalization beyond this cohort. No result
from this analysis describes the original extra-trees models.
