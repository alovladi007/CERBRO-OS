# Does the position of an omitted run affect cross-mode decoding?

Frozen at the end of the history transfer study (fd43666), before computing
the crossed run grid. Earlier all-run and within-mode outcomes were known.
This is exploratory reuse of EEGMMIDB v1.0.0. See [source and
attribution](CROSS-TASK-RESULTS.md).

* Keep the paired cohorts, participant split, three run positions per
  task, trial screening, two-second post-cue features, class coding and
  estimators from [history transfer](HISTORY-TRANSFER-PROTOCOL.md).
  Use only training participants when learning the spatial basis,
  cue weights, feature scaling and ridge coefficients. Never supply cue
  history at inference. Retain first cues. No tuning.
* For each training mode omit exactly one run position across all 60
  training people, then predict all three run positions of the opposite
  mode in the 43 or 41 test people. Do this for ordinary and balanced
  training and each possible omission. Also verify same-mode diagonal
  results against the previously published run checks. Check every
  full-cohort prediction with the second numerical solver.
* Compare the diagonal (omitted and tested positions coincide) with
  the mean of the two off-diagonal fits in the same test column. Each
  fit uses two training runs per person. Exact trial counts may differ.
  Compute both class recalls per person, average them, then average over
  the three test positions equally within person. For off-diagonals
  average scores, never predictions. Preserve pairing by participant.
* Primary comparison is diagonal minus off-diagonal under ordinary
  movement training for fists versus feet imagery. Report the same
  difference under balancing, the difference of those differences,
  and the effect of balancing in each grid cell and in each subset
  (diagonal and off-diagonal) for all four directions. Include pooled
  paired gains and losses by instruction for each cell.
* Use 10,000 shared test-person bootstrap draws per instruction pair
  (NumPy default_rng seeds 61225 unilateral and 61226 bilateral).
  Report percentile intervals at 2.5% and 97.5% conditional on training.
  No independence assumption across positions, no multiplicity adjustment,
  no causal interpretation. Repeated scoring does not increase the number
  of held-out trials. Keep rows, predictions, draws and weights private.
