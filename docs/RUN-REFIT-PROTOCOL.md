# Run-position sensitivity with training uncertainty

This supplement follows the observed [run-position grid](RUN-TRANSFER-PROTOCOL.md).
Freeze the following before measuring refit outcomes. Keep all four
directions and the original primary contrast. No neural training, new
participants or changes to model specifications.

* For each instruction pair reuse 1,000 participant draws from the
  [history transfer protocol](HISTORY-TRANSFER-PROTOCOL.md), seeds 8351
  and 8352. Draw training and test participants independently with
  replacement. Within a draw keep every run and mode for each selected
  person together, including duplicate selections.
* For each of three omissions relearn ordinary and history-balanced
  post-cue classifiers from the other two training runs, including
  recalculation of cue weights. Use both modes as sources, testing the
  opposite mode only. Verify original predictions against the fixed
  run grid before resampling.
* Recompute five paired contrasts per target within each draw. These are
  the same-position minus other-position difference under each strategy,
  the difference of these differences, and the change from balancing in
  each of the two position groups. Use equal test-position and participant
  weighting as before. Retain the pairings through subtraction.
* Publish 2.5% and 97.5% empirical percentiles and sign counts with
  tolerance 1e-12. Report all outcomes together. No adjustment for multiple
  comparisons. These exploratory resamples do not represent new participants.
  Keep records, individual scores, draws, model parameters and predictions private.
