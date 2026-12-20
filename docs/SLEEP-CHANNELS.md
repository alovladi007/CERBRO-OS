# Does adding eye channels help both classifiers equally?

The [follow-up plan](SLEEP-CHANNELS-PLAN.md) at `c288119` preceded this
joint calculation. The aggregate gains were already known. Both studies
use the same recordings, rankings of participants, folds, stages and
feature digest. We reproduced the [original forest](SLEEP-FOREST-PAIRS.md)
and the [linear study](SLEEP-LINEAR-RESULTS.md), checking each person's
stage support in each window before taking paired differences.

## Equal-person estimates

Adding EOG improved accuracy by 1.757 points in the forest and 2.041
points in the linear classifier. Their paired difference was −0.284
points, with a 95% interval from −0.708 to +0.147. The overall result
leaves either ordering plausible. It does not demonstrate equivalence.

| Reference | People | Forest gain | Forest gain minus linear gain |
| --- | ---: | ---: | ---: |
| Full | 78 | +1.757 [1.222, 2.310] | −0.284 [−0.708, 0.147] |
| Sleep context | 78 | +2.257 [1.409, 3.163] | −1.192 [−2.002, −0.357] |
| Outside wake | 78 | +1.347 [0.653, 2.170] | +0.611 [0.285, 0.982] |
| All wake | 78 | +0.742 [0.067, 1.471] | +0.322 [−0.121, 0.778] |
| Inside wake | 78 | −1.633 [−3.011, −0.349] | −0.614 [−2.016, 0.589] |
| Stage 1 | 78 | +7.155 [4.414, 9.936] | +3.167 [0.726, 5.925] |
| Stage 2 | 78 | +2.671 [1.186, 4.284] | −4.085 [−5.948, −2.300] |
| Stages 3 and 4 | 72 | −2.938 [−6.021, −0.352] | −2.484 [−5.586, 0.191] |
| REM | 78 | +5.345 [1.414, 9.021] | −1.013 [−3.624, 1.637] |

Units are percentage points of accuracy for the overall comparisons and
recall for each reference stage. Outside context contains wake only.
Six people had no retained deep sleep. The stage estimates overlap and
have no multiplicity adjustment. The changes compare the incremental
value of the channels within these fitted systems. They do not measure
the absolute performance gap or isolate an underlying mechanism.

The pooled overall difference was −0.322 [−0.748, +0.113]. All pooled
results are available under **Weight each epoch equally** in the forest
comparison and in its EOG export. Full and context windows reuse the
same predictions. The selected sleep window depends on known labels.

## Independent arithmetic

Run `python scripts/sleep_channels.py "$PRIVATE_SLEEP"` with the
verified cache from the forest replay. The calculation resamples the
same people across both methods, keeping both nights together. One
implementation uses multiplicity weights on paired gains. A second
directly indexes each method at every draw and subtracts estimates.
The 10,000 draws per comparison use seed 818. Agreement is required
within 1e−12. Two complete executions returned byte-identical JSON.
Intervals condition on fixed fits. No per-person output is released.

Uses information from Kemp (2013), [Sleep-EDF Expanded 1.0.0](https://doi.org/10.13026/C2X676),
PhysioNet. ODC Attribution 1.0.
