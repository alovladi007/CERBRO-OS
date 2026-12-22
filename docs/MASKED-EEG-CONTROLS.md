# Follow-up controls for sensor reconstruction

The [planned experiment](MASKED-EEG-PLAN.md) found 97.15% lower post-cue
error using other sensors and 97.29% lower pre-cue error. That target may
be dominated by shared amplitude. Fix these exploratory controls after
seeing those results and before evaluating the controls.

Use the identical trials, two windows, patch statistic, person folds,
ridge penalty and equal-person reduction against the training mean.
Build four sensor pairs using C3 minus FC3, C4 minus FC4, C1 minus C5,
and C2 minus C6. Do the subtractions on raw microvolts before computing
block standard deviations. Predict the first two pairs in turn from the
other three at the same time. The pairs share no electrodes. Compare
against single electrodes C3, C4, C1 and C2 with the same feature count
and left and right targets. Repeat with the original nine predictors.
Use separately fitted coefficients for each target, window and position.

For a negative control in each analysis, rotate the test input rows only
within each person by floor(half their accepted trial count) in stored
order, retaining block position and target order. Require a derangement.
Apply the original fold fit without refitting on rotated data. This
preserves person-specific amplitude and changes synchrony, though trial
order, recording drift or run differences can still matter. Check
predictions against independent augmented least squares, and verify
the unmodified nine-sensor results against the first experiment.

Report only aggregate mean errors and reductions. Differencing cancels
a common additive reference but changes spatial scale, source content
and noise. A change in relative error cannot identify artifact, a
mechanism, or downstream value. There is no inferential test or release
of individual signals, parameters or predictions.
