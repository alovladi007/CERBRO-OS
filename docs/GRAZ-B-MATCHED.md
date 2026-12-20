# Does the training session matter at equal sample size?

This exploratory follow-up was designed after seeing the
[initial results](GRAZ-B-RESULTS.md). It reuses the same nine people
and the exact 2,241 evaluation trials in sessions 4 and 5. It is a
sensitivity analysis within one study. It cannot establish causality,
replication in a new cohort or an optimal training budget.

## Matched design

All nine people have at least 35 retained trials per side in each
screening session and at least 52 per side in session 3. Within each
person and each of 250 draws (NumPy generator seed 20261220), sample
without replacement within side and session.

* Start with 10 left and 10 right trials from each of sessions 1 and 2.
  These same 40 trials form the base for both larger plans.
* The extra screening plan adds 10 more per side from each screening
  session, disjoint from the base, reaching 80 trials.
* The extra feedback plan instead adds 20 per side from session 3,
  reaching 80 trials with the same class balance.

Use the original three bands, ridge penalty and pre/post windows.
Reuse the same draw across windows. Fit preprocessing only on the
selected training examples. The main contrast is extra feedback minus
extra screening in post-cue balanced accuracy. The secondary comparison
is extra screening minus the 40-trial base. Show pre-cue results for both.
The order, dates, context and signal acquisition settings of the
sessions remain confounded even after matching sample size.

Report the mean over draws per person before averaging people. For the
paired 95% interval, resample those nine participant means together
20,000 times using seed 20261221. Separately report the middle 95% of
the 250 group-mean changes over training draws, holding people fixed.
The draws are not additional participants. Check predictions with
augmented least squares. Publish no individual scores or features.
