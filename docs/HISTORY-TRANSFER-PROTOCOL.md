# Does cue balancing help transfer between movement and imagery?

Frozen after 2a3f804, before scoring these new comparisons. The ordinary
transfer and same-mode history results are known. The original test people
remain excluded from all fitting. This exploratory sensitivity study reuses
the same participants. It cannot independently confirm the prior findings.
See [public source and credit](CROSS-TASK-RESULTS.md) and the existing
[weight definition](HISTORY-BALANCE-PROTOCOL.md). No neural training.

* Require the four paired cohorts and ordinary spatial scores to reproduce.
  Use post-cue EEG only, all runs, and the same filters, ridge penalty,
  preprocessing and splits. Fit ordinary and history-balanced models on
  each training mode, scoring both on each test mode. Test history is
  unavailable to the predictors. Include first cues at unit training mass.
* Primary contrast is balanced minus ordinary training for movement to
  bilateral imagery, the previously observed largest transfer drop.
  Report all four directions. Use balanced accuracy per participant then
  average participants. Tabulate gains and losses per cue. Compare with
  the same-mode effect and report the difference of effects (cross minus
  within). No threshold tuning, significance tests or multiplicity claims.
* For each instruction pair use the original paired training bootstrap,
  NumPy default_rng 8351 for unilateral or 8352 for bilateral, 1,000 draws.
  Draw 60 training people then 43 or 41 test people with replacement.
  Keep every trial together and use identical indices across all fits,
  modes and contrasts in each draw. Recompute cell frequencies on each
  resampled training set, refit all parameters and retain the original
  labels for duplicates. Abort on any missing non-first training cell.
  Report percentile bounds at 2.5% and 97.5%, and positive, negative and
  tied draws at tolerance 1e-12. Also report 10,000 paired test-only draws
  with the original main seeds 3701 and 3702, conditional on fixed fits.
* Check full-sample predictions using independent linear algebra. Require
  the ordinary transfer resampling intervals and sign counts to match
  the original refit evidence and the same-mode point estimates to match
  the earlier balancing report. Keep recordings, trial data, predictions,
  weights and draws private. Publish aggregate results only.
