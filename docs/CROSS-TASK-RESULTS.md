# Movement and imagery in the same people

The same 60 training participants contributed both movement and imagery
in each comparison. We tested both training modes on identical held-out
instructions. All four point estimates favored training on the same mode.
When training and test people were both resampled, all four intervals
included zero. This does not establish equivalence.

| Test instructions | Test people | Trials | Same mode | Other mode | Change in points | 95% test only | 95% with refits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Left / right movement | 43 | 1,920 | 61.22% | 59.36% | −1.86 | −3.77 to +0.12 | −5.01 to +1.41 |
| Left / right imagery | 43 | 1,918 | 59.00% | 58.37% | −0.63 | −3.24 to +1.92 | −3.07 to +3.25 |
| Fists / feet movement | 41 | 1,823 | 64.13% | 62.24% | −1.89 | −5.17 to +1.40 | −5.74 to +2.67 |
| Fists / feet imagery | 41 | 1,833 | 62.88% | 58.34% | −4.54 | −7.13 to −1.95 | −6.95 to +0.88 |

The [analysis plan](CROSS-TASK-PROTOCOL.md) preceded scoring. Values are
post-cue spatial EEG balanced accuracy, averaging the two class recalls
within each person before averaging people. Differences use unrounded
values. Participant sets overlap across rows. The conditional interval
uses 10,000 participant draws. The last column uses 1,000 paired training
draws per task, fitting both modes again for each draw and independently
resampling test participants. The [refit plan](CROSS-TASK-STABILITY.md)
followed inspection of the unilateral results. These exploratory intervals
omit multiplicity adjustment.

## Why cue history matters

Across 1,791 non-first unilateral imagery trials, a history-only model
trained on movement correctly predicted all 1,366 switches and missed
all 425 repeats. That gives 76.27% pooled accuracy. Giving each transition
and both instruction classes equal weight lowered the score to 50%.
Post-cue spatial EEG went from 58.46% to 58.48% under the same reweighting.
For bilateral imagery, history went from 75.22% to 50% and spatial EEG
from 58.09% to 57.67%.

These pooled rates exclude first cues. Their denominator differs from
the person-mean table. Reweighting observed recalls cannot simulate how
people would behave under a different sequence. Target location, visual
processing, muscle and eye activity can all influence the results.
Instruction prediction cannot establish voluntary control or clinical
performance.

## Coverage and checks

All 1,526 EDFs matched the pinned release checksums. They contain
3,613,708,800 bytes and 1,780,056,064 EEG channel samples, excluding
annotation channels. Of those recordings, 218 are inventory-only baselines
and 1,308 are task recordings. The 981 additional motor recordings complement
the existing 327 unilateral imagery runs from the same source cohort.

| Task | Invalid runs | Cues in valid runs | Timing | Amplitude | Ineligible trials | Unpaired trials | Train | Test |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Left / right movement | 9 | 4,777 | 5 | 88 | 0 | 78 | 2,686 | 1,920 |
| Left / right imagery | 9 | 4,768 | 3 | 99 | 56 | 0 | 2,692 | 1,918 |
| Fists / feet movement | 9 | 4,759 | 3 | 110 | 69 | 76 | 2,678 | 1,823 |
| Fists / feet imagery | 9 | 4,770 | 3 | 91 | 62 | 89 | 2,692 | 1,833 |

The primary replay matched the five original unilateral imagery confusion
matrices and person-mean scores. Across 7,494 held-out trials, two training
modes and five models, a second implementation using Cholesky whitening
and augmented SVD least squares agreed on 74,940 decisions. Both solvers
use the same inputs. This is a numerical cross-check within one study,
separate from the neural encoder training audit.

## Reproduce the main analysis

Use Python 3.12 and [the pinned scientific stack](../scripts/requirements-transfer.txt).
Keep the cache outside the repository. It contains individual features and labels.
For offline use, append `--local "$EDF"` to the first Python command with the
complete release and checksum list in a flat private directory.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
P="$HOME/cerebro-motor-study"
mkdir -p "$P"
python3 scripts/motor_release.py "$P/cache"
python3 scripts/cross_task.py "$P/cache" > "$P/study.json"
python3 tests/test_cross_task.py
```

Uses information from [Schalk G (2009), PhysioNet EEG Motor
Movement/Imagery Dataset v1.0.0](https://doi.org/10.13026/C28G6P),
RRID SCR_007345, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/).
Credit Schalk et al. (2004), BCI2000, and Pollard et al. (2026), PhysioNet.
