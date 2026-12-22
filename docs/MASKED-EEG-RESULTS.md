# Recovering EEG amplitude from other electrodes

The [plan](MASKED-EEG-PLAN.md) was committed as `b35dfe6` and the
[follow-up controls](MASKED-EEG-CONTROLS.md) as `a2105df`. We used only
the 60 development participants from the PhysioNet motor imagery study.
All 2,692 trials reproduced the original training pin, label, ordering
and grouping in both windows. The other 43 people remain outside this
experiment. This is an original linear baseline informed by the
[Universal Brain Model review](UNIVERSAL-BRAIN-REVIEW.md).

## Findings

The metric is equal-person mean squared error in natural log standard
deviation of a half-second block. The percentage gives the reduction
relative to the fold training mean. It is not classification accuracy.

| Available features | Before cue MSE | Reduction | After cue MSE | Reduction |
| --- | ---: | ---: | ---: | ---: |
| Training mean | 0.40946 | 0% | 0.41077 | 0% |
| Nine other electrodes, same time | 0.01110 | 97.29% | 0.01170 | 97.15% |
| Three other times, same electrode | 0.10598 | 74.12% | 0.10168 | 75.25% |
| Both sets of features | 0.01109 | 97.29% | 0.01167 | 97.16% |

For the primary post-cue comparison the five reductions ranged from
95.74% to 97.85%. A second implementation reconstructed the visible
cells and checked all 172,288 predictions with augmented least squares
against the ridge normal equations. Both implementations use the same
verified events and raw samples. This checks the calculation and is
not an independent cohort.

| Predictors | Before cue aligned | Before cue rotated | After cue aligned | After cue rotated |
| --- | ---: | ---: | ---: | ---: |
| Nine single electrodes | 97.29% | 55.63% | 97.15% | 56.02% |
| Three single electrodes | 94.89% | 54.67% | 94.87% | 54.73% |
| Three disjoint bipolar pairs | 73.30% | 57.37% | 72.74% | 57.07% |

The follow-up reproduced the nine-electrode results within 1e-10.
A shift to a different trial in the same participant left substantial
predictive value. Person-specific amplitude, stable noise, order or run
effects could contribute. Differencing disjoint electrodes cancels a
common additive reference and changes the target. Its percentage uses
its own baseline. Differences between rows do not quantify the share
due to any one mechanism. A low reconstruction error on these signals
does not establish useful cue information, waveform restoration, or a
benefit from a pretrained model.

## Offline reproduction

Use the pinned imagery environment and two private inputs outside the
repository. The first is the verified imagery release. The second is the
[verified training cache](EEG-ENCODER-PROTOCOL.md). Both scripts verify
all development recordings they use, reject a changed training split and
write aggregate JSON to standard output only.

```sh
python scripts/masked_eeg.py "$IMAGERY" "$TRAINING_CACHE"
python scripts/masked_controls.py "$IMAGERY" "$TRAINING_CACHE"
python -m unittest discover -s tests -p 'test_masked*.py'
python scripts/verify_foundation_tables.py
```

The last command separately checks the 24 pooled model tables against
exact rational arithmetic. It requires Node and no raw data.

Derived from Schalk G (2009), [EEG Motor Movement/Imagery Dataset
v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet,
[ODC-By 1.0](https://opendatacommons.org/licenses/by/1-0/).
See the [imagery protocol](MOTOR-IMAGERY-PROTOCOL.md) for trial selection.
