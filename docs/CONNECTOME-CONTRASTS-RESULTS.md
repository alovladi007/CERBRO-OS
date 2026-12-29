# EEG differences gave no clear gain for predicting fMRI differences

**Predicting zero difference was slightly more accurate than using the
difference in alpha EEG connectivity.** Across four held-out centers the
EEG model increased mean squared error by 0.003273%. The conditional 95%
interval for gain ran from −0.015862% to +0.001641%. Using the EEG from
two entirely different people at the same center gave nearly identical
error. The analysis met neither of the two prespecified criteria for a
consistent improvement.

The [plan](CONNECTOME-CONTRASTS-PLAN.md) was published at
`be702f0a35293d9096c5936e15a459568f0b69f4` before measuring these contrasts.
It follows the [earlier individual prediction study](CONNECTOME-RESULTS.md)
and [group map analysis](ATLAS-ALIGNMENT-RESULTS.md). Those studies and
this follow-up share the same people. The new question is whether EEG
captures how two people differ on the **same connection** after canceling
the patterns they share at a center.

## What was held out

The two full-duration archives and the label archive matched all three
commitments in the [manifest](../scripts/connectome.lock.json). Both
atlases covered the same 121 paired sessions and 72 people. At each session
we removed additive endpoint effects and four connection classes from
each modality, then averaged sessions within person. An edge that tends
to be strong for everyone in one acquisition group contributes nothing
to the contrast if its strength is identical across those people.

In each fold one signed slope was fitted using the three other centers,
weighting those centers equally. Multiplying an EEG difference by this
slope predicts an fMRI difference on that edge. The held center supplied
no fMRI during fitting. Assigning the same average fMRI map to both
people always predicts zero difference. Gain is one minus the ratio of
model error to comparator error. Positive values favor the model.

### Primary Desikan comparison over 2,278 edges

| Held center | People | Sessions | Person pairs | Fitted slope | Model MSE | Zero MSE | Gain |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 64 channels, 1.5 T | 16 | 16 | 120 | −0.007082 | 0.054346823 | 0.054347123 | +0.000553% |
| 64 channels, 3 T | 26 | 75 | 325 | −0.039980 | 0.034570902 | 0.034568433 | −0.007145% |
| 64 channels, 7 T | 9 | 9 | 36 | +0.016854 | 0.075937730 | 0.075935686 | −0.002692% |
| 256 channels, 3 T | 21 | 21 | 210 | −0.047121 | 0.080778870 | 0.080775045 | −0.004736% |
| Equal center weights | 72 | 121 | 691 | — | 0.061408581 | 0.061406572 | −0.003273% |

The 691 pairs share participants. Error was averaged across centers before
forming the ratio. Only one center showed a positive point estimate. The
slope even changed sign across folds. Destrieux, with 10,878 edges, also
gave a positive point estimate at just one center, the 64-channel 3 T group.
Its pooled gain was −0.000959% (−0.008118% to +0.001655%).

### Does matching the right people help?

For each target pair we substituted two other people from the same held
center, excluding both targets. Averaging both signs of each eligible
EEG difference cancels its cross term with the target. Every possible
EEG pair appears equally often across targets. This gives the exact
average mismatch error without sampling identities.

| Atlas | Model MSE | Mismatch MSE | Gain over mismatch | Conditional 95% interval |
| --- | ---: | ---: | ---: | ---: |
| Desikan | 0.061408581 | 0.061407095 | −0.002420% | −0.011158% to +0.009069% |
| Destrieux | 0.057229202 | 0.057228751 | −0.000788% | −0.006197% to +0.004678% |

A second check shuffled EEG person means within center and number of
sessions, refitting every slope before scoring each shuffle. Of 19,999
reassignments, 11,583 gave a Desikan gain at least as large as observed.
The plus-one upper tail fraction was **0.5792**. The central 95% of
shuffled gains ranged from −0.014937% to +0.006143%. This comparison
assumes exchangeable participants within strata.

### Model and preprocessing checks

The active comparator fitted a linear kernel ridge model on adjusted
alpha maps to predict adjusted fMRI maps, then differenced its predictions.
It increased error relative to zero at all four centers in both atlases.
Using the original scales or the first released session also gave no
pooled gain with the single slope. Session array order has no verified
chronological meaning.

| Atlas and comparison | Model MSE | Zero MSE | Gain |
| --- | ---: | ---: | ---: |
| Desikan, kernel ridge | 0.062550210 | 0.061406572 | −1.862403% |
| Destrieux, kernel ridge | 0.057797719 | 0.057228653 | −0.994371% |
| Desikan, unadjusted | 0.066965992 | 0.066965423 | −0.000848% |
| Destrieux, unadjusted | 0.060720696 | 0.060718403 | −0.003777% |
| Desikan, adjusted first session | 0.067206105 | 0.067203076 | −0.004506% |
| Destrieux, adjusted first session | 0.062673385 | 0.062672710 | −0.001078% |

## Within-person changes

Only the 64-channel 3 T group had repeat sessions. Three people had two
and 23 people had three. For each of the 72 session pairs we used the
slope learned from the other 46 people at the other centers. We averaged
errors across pairs within each person, then across the 26 people.
Reversing the EEG pairing for the same two sessions changes the sign of
the prediction. Neither atlas showed a clear advantage for matched sessions.

| Atlas | Model MSE | Zero MSE | Swapped MSE | Gain over zero | Gain over swap |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desikan | 0.039406498 | 0.039405755 | 0.039405783 | −0.001884% | −0.001815% |
| Destrieux | 0.037154114 | 0.037154133 | 0.037154154 | +0.000051% | +0.000106% |

The Desikan intervals were −0.023514% to +0.004597% against zero and
−0.026104% to +0.017918% against swapping. The Destrieux intervals were
−0.006250% to +0.002625% and −0.007854% to +0.008365%, respectively.

## Interpretation and uncertainty

All conditional intervals use 10,000 participant bootstrap samples within
centers, keeping sessions together, omitting self-pairs and refitting
the slopes. They describe variation given these centers and available
scans. They cannot establish an effect at a new center or establish
statistical equivalence. The printed precision distinguishes near-ties.
It does not measure biological precision.

Group-average alignment may coexist with very little information about
individual differences under a single shared slope. These results leave
other relationships open. Scanner settings, montage, population, motion,
geography and measurement error can all affect the estimates. Exact
anatomical distances, raw-image quality and cross-center identity linkage
were unavailable. The paired matrices supply no clinical validation or
prospective forecast.

## Reproduction and source

[Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103) ·
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864) ·
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This analysis
projects and differences the processed source maps. The
[aggregate export](../web/lib/connectome-contrasts-evidence.mjs) includes
all center results, denominators, code digests, source commitments and seeds.
It contains no subject identifiers, participant maps or individual scores.

Use Python 3.12.16, NumPy 2.3.5 and SciPy 1.17.0 for the reference run.
Supply the already approved full archives and labels in a mode 0700
directory outside the checkout. The [reader](../scripts/connectome_contrasts.py)
streams one acquisition group at a time. The [estimator](../scripts/contrast_statistics.py)
checks observed losses against explicit differences, weighted resampling
against a covariance identity and shuffled scores against direct recomputation.
No acquisition or external service is invoked.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
python scripts/connectome_contrasts.py "$PRIVATE_CONNECTOMES"
python scripts/connectome_contrasts.py "$PRIVATE_CONNECTOMES" --module | cmp - web/lib/connectome-contrasts-evidence.mjs
CEREBRO_CONTRAST_CACHE="$PRIVATE_CONNECTOMES" python -m unittest discover -s tests -p test_connectome_contrasts.py -v
```

Omit the environment variable for the [tests](../tests/test_connectome_contrasts.py)
to run generated examples and aggregate checks without private inputs.
The full reference replay reproduced the module byte for byte. Floating-point
libraries on other hosts can differ in their last digits.
