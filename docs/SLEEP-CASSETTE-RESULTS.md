# Sleep-stage agreement across 78 people

The two EEG leads achieved **66.49% macro F1** on 408,916 windows
from 153 nights. Adding horizontal EOG improved the paired score by
3.76 percentage points (95% participant interval +2.87 to +4.64).
An eye channel can carry brain as well as eye activity. The gain cannot
be assigned to one physiological source.

Open **Research laboratories → Explore sleep validation** at
`/app/#research-labs/sleep-validation`. Select inputs, inspect confusion
cells by reference or predicted stage, switch evaluation windows and
download the full group report. The read-only endpoint is
`GET /api/v1/eeg/sleep`. No individual stages or trained trees are included.

## Why accuracy alone is misleading

Wake accounts for 279,547 of the 408,916 retained windows. A model that
always predicted wake would be correct 68.36% of the time. The EEG-only
model classifies 84.13% correctly but has low precision and recall for
stage 1. Among 21,479 windows rated stage 1, it identified 8,669 correctly,
called 6,237 REM and called 4,035 stage 2. It also mislabeled 14,764
wake windows as stage 1. Each stage has the same weight in macro F1.

| Input | Macro F1 | 95% interval | Accuracy | Balanced accuracy | Cohen’s κ |
| --- | ---: | ---: | ---: | ---: | ---: |
| Both EEG leads | 66.49% | 64.42–68.48% | 84.13% | 71.59% | 0.697 |
| Horizontal EOG | 56.22% | 54.07–58.27% | 77.86% | 63.03% | 0.596 |
| EEG and EOG | 70.24% | 68.42–71.92% | 85.91% | 75.05% | 0.730 |
| Recording progress | 32.82% | 31.91–33.68% | 62.53% | 39.07% | 0.351 |

Paired changes use full precision before rounding. The primary EEG
breakdown uses the historical technician ratings with stages 3 and 4
combined. The same EEG models generated all five rows.

| Stage | Reference count | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: |
| Wake | 279,547 | 97.85% | 92.35% | 95.02% |
| 1 | 21,479 | 24.75% | 40.36% | 30.69% |
| 2 | 69,110 | 85.18% | 70.63% | 77.23% |
| 3 and 4 | 13,033 | 62.36% | 89.66% | 73.56% |
| REM | 25,747 | 49.13% | 64.93% | 55.94% |

### Sensitivity to extended wake periods

Within the first through last rated sleep epoch plus 30 minutes on each
side, 194,374 windows remain. EEG accuracy decreases to 70.68% while
macro F1 decreases to 65.59%. Combined macro F1 is 68.89%. The difference
is +3.30 points (+2.33 to +4.27). This subset uses the reference labels
and the original predictions. A prospective system would not have those
boundaries in advance.

## Checks and limitations

The [protocol and reproduction commands](SLEEP-CASSETTE-PROTOCOL.md)
describe the public source, numeric settings, window selection, hash lock
and recovery path. We verified 306 original files. Of 416,424 windows,
1,335 were unscored or uncovered, 128 were marked movement and 6,045 failed
the common signal range check. Participants, including both nights where
available, belong to one of five folds. Each held-out person is absent
from training. There is no across-night label smoothing.

All 20 models completed. Memory interruptions required streaming the
feature columns and resuming tree sums in order. The final analysis
revalidated the pinned feature digest and checked pooled confusion,
macro F1 and kappa against scikit-learn. The intervals resample whole
participants 10,000 times with the predictions fixed. They omit retraining
variability and do not measure generalization to another population.
This single-cohort historical scoring analysis has no clinical validation.

Uses information from [Kemp B (2013), Sleep-EDF Database Expanded 1.0.0,
PhysioNet](https://doi.org/10.13026/C2X676), under
[ODC-By 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/).
See the protocol for full credit and companion publications.
