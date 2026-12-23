# Can a label-free spatial representation retain instruction information?

Exploratory benchmark frozen after the imagery history analysis in b64b8c3.
Use the same 327 public EEGMMIDB unilateral imagery EDFs, trusted private
reductions, exclusions, features, training participants (60) and held-out
participants (43). See [attribution and limitations](CROSS-TASK-RESULTS.md).
Earlier test results are known. This benchmark involves no neural fitting,
new people, hyperparameter selection or claims of independent replication.

1. Use the all-run imagery cohort. Require the previously published
   within-imagery pre-cue and post-cue spatial fits to reproduce before
   comparison. Fit separate models for each window.
2. For each trace-normalized ten-channel spectral covariance C, form
   0.9 C + 0.01 I. Use its symmetric natural matrix logarithm. Vectorize
   the upper triangle with off-diagonal entries scaled by sqrt(2), giving
   55 features per band. Center using training trials and fit PCA separately
   per band without labels. Keep four directions of highest variance per band
   to match the existing 12 spatial components. No data-dependent rank choice.
   Verify training-only projection geometry with a second decomposition.
3. Fit the existing standardized ridge classifier with penalty 10 on these
   12 features and training labels. Do not refit any transform on held-out
   observations. Report variance retained per band on training trials only.
4. Primary comparison is post-cue PCA minus post-cue supervised spatial
   filtering. Controls are the corresponding pre-cue comparison and post
   minus pre within each representation. Use ordinary training for all.
   Score balanced accuracy per person then average. Compute paired percentile
   intervals from 10,000 resamples of test people (NumPy default_rng seed
   61224), conditional on training. Show paired changes by instruction,
   keeping participants and predictions private. No multiplicity adjustments.
   Explained variance is a reconstruction measure and may not track decoding.
