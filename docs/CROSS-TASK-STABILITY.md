# Sensitivity to training participants and cue history

Exploratory extension after inspecting unilateral post-cue changes. Use the
same paired sets, tasks and spatial classifiers as the [main analysis](CROSS-TASK-PROTOCOL.md).
Do not select a classifier using these results.

1. Resample training people with replacement 1,000 times. Keep all their
   trials in both modes. Learn the entire post-cue spatial transform and
   ridge fit on each resampled training group. Draw a separate equal-size
   bootstrap sample of test people in each replicate. Share both draws
   across modes. Use NumPy default generator seed 8351 for unilateral and
   8352 for bilateral, alternating training and test draws. Compare
   cross-mode minus within-mode post-cue person-mean balanced accuracy
   with the same metric from the fixed training data. Use linear percentile
   endpoints. Report how often the difference is positive, zero or negative.
   A bootstrap frequency is not a posterior probability.
2. For each test mode report correct and total instructions for the
   cross-mode history, post-cue, control and combined models, split by
   first, repeated and changed instruction relative to the immediately
   preceding annotated non-rest cue, even if that cue failed screening.
   Report counts for both classes. Reconcile them to the full confusion
   matrices. For each model average pooled recall across both classes
   and both transitions equally, excluding first instructions. This is
   a descriptive reweighting. Contrast it with pooled accuracy on the
   same non-first trials. This does not isolate a causal brain response.
3. Check each refitted classifier on the unresampled training set against
   the main calculation. Publish no sampled IDs, trials or weights.
