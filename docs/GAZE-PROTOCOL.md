# Sensitivity to eye-channel signals in personal calibration

Exploratory follow-up after [the Graz finding](EEG-TRANSFER-RESULTS.md).
The nine people's EOG summaries already predicted the instructed hand as
well as or better than the spatial EEG classifier. The directional cue and
the requested movement coincide. We cannot establish a neural origin or
isolate gaze with these data. Before computing additional outcomes, define
the following sensitivity checks.

## Design

Use the identical verified 18 Graz MAT files, marked-artifact exclusions,
retained trial order, 500-sample windows, channel map and target labels of
[the original study](EEG-TRANSFER-PROTOCOL.md). Fit separate personal models
on day T and test on day E, once in each of the two windows. No other data,
tuning, masking based on new channels, fitting to test samples or using the
other window in a prediction. Pre-cue scores are timing controls. Replicate
the original spatial scores, post-cue eye-only scores and confusion exactly.

1. Use the existing EEG spatial and three-channel EOG summary classifiers.
2. For each window and person, remove each channel's temporal mean within
   each trial. Concatenate training samples across trials, with three eye
   channels as predictors and ten EEG electrodes as responses. Fit ordinary
   least squares by SVD with no intercept. Require full predictor rank.
   Apply these fixed coefficients separately to each training and test
   trial. Use the original trace-normalized spectral covariances, supervised
   spatial filters and ridge pipeline on the residual EEG. Check agreement
   with an independent normal-equations solution and training orthogonality.
3. Project the EEG from the three eye channels alone using the same T-day
   coefficients. Apply the same spatial pipeline to this fitted component.
   This tests whether the linearly shared component carries information in
   the original bands. Low effective rank and shrinkage limit interpretation.
4. Combine the nine original eye summary variables with the twelve residual
   EEG log-variance features before training-only standardization. Run the
   same ridge model. Compare its score against the eye-only score. This is
   a predictive comparison, not a formal conditional independence test.

Report all person-mean balanced accuracies, pooled confusions and paired
differences for residual minus original, residual minus shared, combined
minus eye, and residual after minus before. Use the original 10,000
participant resamples, seed 742. Intervals condition on the fitted models.
Report the fraction of demeaned test EEG sum of squares removed, averaged
equally across people, allowing negative values. Do not publish individual
rows, coefficients or derived waveforms.

Projection may remove brain activity, miss lagged or nonlinear eye effects
and fail to transfer between days. An accurate residual model would not
rule out cue processing or residual artifact. A study with randomized cue
mapping, independent eye tracking and an uncued control is still needed.

Source credit, license and release references are in the original protocol.
Graz data by Brunner, Leeb, Müller-Putz, Schlögl and Pfurtscheller,
Graz University of Technology, BNCI 001-2014, CC BY-ND 4.0. No recordings
or adapted datasets are distributed.
