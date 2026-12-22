# Linking cue sensitivity to measured overlap

The [transfer replay](TRANSFER-PAIRS.md) and [imagery replay](IMAGERY-OVERLAP.md)
already report paired counts. This exploratory secondary analysis is planned
after seeing those results. Use only the same 43 held PhysioNet participants
and both days together for the nine Graz participants. Do not borrow pooled
counts for individual days, personal calibration, or Cho. Hold predictions
and reference classes fixed regardless of the hypothetical class slider.

1. Check every available pair against its exact hand margins, participant
   and trial counts, recording index and source protocol. Check the shared
   PhysioNet timing contrast across replays. In reversed comparisons exchange
   corrections and losses and retain joint successes and failures.
2. For a missing comparison A versus B, consider only methods C measured
   against both A and B in the same cohort. Within each hand split on C
   being correct or wrong. Bound joint success in each stratum by the
   intersection limits for sets of the two known sizes. Add the disjoint
   counts, then intersect ranges across single intermediaries. Never label
   inferred limits as observations. Leave direct margins alone if no such
   method exists.
3. Independently minimize and maximize joint success over nonnegative
   integer counts for the 32 possible five-method correctness patterns
   within each hand, subject to all single and measured pair margins.
   Check all direct pairs and ensure every displayed bound contains the
   entire feasible range. Report whether the simpler construction achieves
   both endpoints on these data. Avoid claims about other graph structures.
4. Show counts separately from uncertainty. Report how many of the 20
   unordered cohort comparisons have direct measurements, how many
   remaining ranges tighten, and by how many trials. No hypothesis tests,
   new fitting, inferred participant statistics or individual predictions.
