# Stability of the timing interval

The original motor study and later transfer study show the same balanced
timing change on the same 43 people. Their two published 10,000-draw
percentile intervals put the lower endpoint on different sides of zero.
They used seeds 412 and 742. This follow-up addresses simulation variability
after observing that discrepancy.

* Reproduce the original source split and check the 327 recordings, screening,
  previously published five-model summaries and hand-specific paired outcomes.
  Check both historical timing intervals using their own seeds.
* For the same after-minus-before local EEG contrast, compute both the
  participant-mean balanced change and the pooled-trial change. Also check
  the newer pooled interval using the original xorshift generator.
* Use the same participant draws for both scores. Make 100 consecutive
  blocks of 10,000 draws from the NumPy default generator seeded 20261221.
  Keep people and trials paired. Report pooled one-million-draw percentile
  endpoints, the range of block endpoints, and how many blocks contain zero.
  Compare every weighted draw with direct indexing. Compute pooled quantiles
  both with linear interpolation on sorted values and NumPy.
* Report simulation variability descriptively. Do not choose a favorable
  seed, change the primary test, treat blocks as cohorts, or use the
  fraction of intervals covering zero as a probability of a hypothesis.
  Increasing draws reduces computational noise only. The sample and fitted
  models remain fixed.

Uses the [same licensed data and attribution](IMAGERY-OVERLAP.md).
