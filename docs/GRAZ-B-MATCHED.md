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

## Observed results

The [plan](https://github.com/alovladi007/CERBRO-OS/commit/6c0bb27726dc8719692674e4098279cc0a11d768)
preceded these follow-up fits. On the same 2,241 test trials, the
40-trial base averaged 65.48% balanced accuracy. Training on 80 screening
trials reached 67.88%. Training on the 40-trial base and 40 feedback
trials reached 70.03%.

| Comparison | After cue | Participant interval | Training draw range | Before cue |
| --- | ---: | ---: | ---: | ---: |
| Feedback mix minus screening at 80 | +2.15 pp | +0.11 to +4.79 | +0.06 to +5.18 | +0.18 pp |
| 80 screening minus 40 screening | +2.40 pp | +1.21 to +3.80 | −0.53 to +5.95 | −0.18 pp |

Seven of nine people improved on the first contrast, averaged across
draws. The group mean was positive in 245 of 250 draws. The 13,500
fitted models produced 3,361,500 decisions across repeated evaluations of
the same trials. These are not independent observations. Participant
intervals and training draw ranges measure different sources of
variation. Neither is a simultaneous interval across analyses.

To reproduce, prepare the [private checkpoints](GRAZ-B-RESULTS.md#restart-and-reproduce)
and run the following commands. Open the same study in Research
laboratories to compare the two windows and export the follow-up JSON.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python scripts/graz_b_matched.py "$P" > "$P/matched.json"
python tests/test_graz_b_matched.py
node --test tests/graz-b.test.mjs
```
