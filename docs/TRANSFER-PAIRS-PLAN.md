# Same-trial checks on spatial EEG transfer

This exploratory analysis follows inspection of the existing
[transfer summaries](EEG-TRANSFER-RESULTS.md) and [imagery pairs](IMAGERY-OVERLAP.md).
We know the margins. Freeze the following choices before computing new
joint counts. Preserve the original training set, model parameters,
screening, held-out assignments and primary analyses.

* Use the PhysioNet evaluation participants for a source check. Use both
  Graz days for an external check only if all 18 original inputs pass the
  archived digests. Keep each person's two days together. Report the two
  cohorts separately. No calibration or fitting on the target cohort.
* Compare local post-cue power with post-cue spatial EEG, pre-cue spatial
  with post-cue spatial EEG, and fitted cue history with post-cue spatial EEG.
  Also compare local pre-cue with local post-cue power to check the earlier
  source result. Report all four comparisons on exactly the same retained
  instructions within each cohort.
* Match all five models' reference confusion and equal-person balanced
  summaries. Check predictions individually using the independent whitening
  and ridge implementations. Tally both correct, second only correct,
  first only correct and both wrong within instructed side. Independently
  count cells a second way. Fail on any disagreement.
* Estimate the changed fraction and net accuracy change using pooled trials.
  Separately estimate the balanced change, averaging left and right recalls
  within each person before averaging people. Resample participants 10,000
  times with replacement using NumPy default generator seed 742 and the
  original order within each cohort. Use shared indices for all comparisons.
  Check 95% linear percentile intervals against direct indexing. Keep
  person rows, recordings, fitted parameters and predictions private.

The two cohorts differ in task, equipment and screening. Nine people give
limited information about external variability. These descriptive intervals
condition on the fitted models, omit multiplicity adjustment and do not
replace the earlier training-refit sensitivity. Visual cues and intended
hand coincide. Changes in agreement cannot identify voluntary control.

Uses information from Schalk G (2009), [PhysioNet EEGMMIDB 1.0.0](https://doi.org/10.13026/C28G6P)
under ODC-By 1.0, and Brunner et al., Graz University of Technology,
[BNCI 001-2014](https://bnci-horizon-2020.eu/database/data-sets) under
CC BY-ND 4.0. See [the original protocol](EEG-TRANSFER-PROTOCOL.md) for credit.
