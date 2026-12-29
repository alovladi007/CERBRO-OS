# Four local EEG references improved the model but lost to the training mean

**Calibration failed the primary comparison at all four held-out centers.**
With equal center weights, mean squared error was 0.04305505 after
calibration and 0.04123106 using only the training participants’ mean
fMRI map. Calibration increased error by **4.424%**. The approximate
95% interval ranges from 3.037% to 5.811% higher error.

Calibration reduced error by **8.710%** relative to the original
five-band EEG model. This secondary improvement did not make the
calibrated model preferable to the simpler benchmark. The study adds
no new participants or centers to the [original analysis](CONNECTOME-RESULTS.md).

## What was available at prediction time?

We held out each acquisition group in turn. The fixed ridge model used
EEG and fMRI from the other three groups, with one equally weighted
average per training person. The prediction at the held center used
the target person’s EEG and four other local people’s EEGs. It subtracted
the panel’s average predicted fMRI map from the target prediction and
added back the training mean fMRI map. No fMRI from the held group
entered the prediction.

The local reference could remove a shared offset in the predicted maps.
It also introduced error from relying on only four people. We calculated
expected squared error over **all** distinct panels, including the
sampling variance. Taking the average prediction first would leave out
that variance. For a negative control we substituted a different
person’s EEG from outside the same panel, always excluding the target.

The [study plan](https://github.com/alovladi007/CERBRO-OS/blob/728ee5c8a813edf84e4f69ce65d6422cc38a67c8/docs/CONNECTOME-CALIBRATION-PLAN.md)
was published with the original results known. This exploratory replay
uses full-duration Desikan connectivity estimates. Each session has
2,278 undirected edges across 68 regions for fMRI and for each of five
EEG imaginary-coherency bands. We retained the original scaling, training
intercept and penalty of one. This absolute prediction problem is
separate from [predicting differences in adjusted maps](CONNECTOME-CONTRASTS-RESULTS.md).

## What changed at each center?

Each cell below is mean squared error across edges, averaged within
people and then across people in a center. Lower is better. The
calibrated and mismatched columns both include panel variation.

| Held group | People | Sessions | Training mean | Original EEG model | Calibrated | Mismatched |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.5 T, 64 channels | 16 | 16 | 0.03607325 | 0.03852028 | 0.03736842 | 0.03736322 |
| 3 T, 64 channels | 26 | 75 | 0.02339268 | 0.02851688 | 0.02605080 | 0.02650923 |
| 7 T, 64 channels | 9 | 9 | 0.05693218 | 0.05745723 | 0.05772552 | 0.05763277 |
| 3 T, 256 channels | 21 | 21 | 0.04852612 | 0.06415695 | 0.05107548 | 0.05135461 |
| Equal centers, primary | 72 | 121 | 0.04123106 | 0.04716284 | 0.04305505 | 0.04321496 |
| Equal people, descriptive | 72 | 121 | 0.03773361 | 0.04475243 | 0.03982403 | 0.04005824 |

The largest improvement over the original model occurred in the
256-channel group (+20.390%). In the 7 T group the calibration slightly
increased error even relative to the original model (−0.467% gain).
Equal weighting of people gave a −5.540% gain against the training mean
and a +11.013% gain against the original model. These point comparisons
have no separate intervals.

## Prespecified comparisons

Gain is one minus calibrated error divided by comparator error. Absolute
reduction is comparator error minus calibrated error. Positive values
favor calibration. Average errors over centers **before** calculating
these effects. Intervals in brackets are paired conditional 95% intervals.

| Comparator | Gain | Absolute reduction in MSE |
| --- | ---: | ---: |
| Training mean, primary | −4.424% [−5.811%, −3.037%] | −0.00182400 [−0.00238517, −0.00126282] |
| Original model, secondary | +8.710% [+5.316%, +12.103%] | +0.00410779 [+0.00215167, +0.00606390] |
| Same panel with a wrong EEG, control | +0.370% [−0.805%, +1.545%] | +0.00015990 [−0.00034942, +0.00066922] |

The model cleared the secondary condition and had lower point error
than the negative control. The primary interval is entirely unfavorable.
The prespecified conditions for a calibration advantage therefore failed.

The absolute advantage over a wrong pairing is inherited from the prior
study. Averaging all eligible assignments gives the same difference
between wrong and matched errors before and after calibration. That
identity held in every group. The relative gain changes because the
wrong-pair error in its denominator changes. The control interval crosses
zero. This control supplies an arithmetic check on the pairing analysis.

## Why did calibration fall short?

With equal center weights, the original model’s excess MSE over the
training mean was 0.00593178. The common displacement of predictions
contributed 0.00458210 and the remaining within-center variation
contributed 0.00134968. The common term includes the alignment of the
predicted group shift with the observed group shift. It can be negative,
as it was at 7 T. It cannot separate scanner effects from biological,
sampling or processing differences.

For calibration, the mean squared size of the correction was 0.00198390.
It included 0.00030885 from sampling the four-person panels. The benefit
of pairing with the correct EEG was 0.00015990. The correction therefore
added 0.00182400 MSE over the training mean. These components follow the
algebra in the [protocol](CONNECTOME-CALIBRATION-PLAN.md).

The 72 people supplied 121 paired sessions. There were 46 single-session
participants, three with two and 23 with three. Only the 64-channel
3 T group had repeated scans. We averaged each person’s sessions before
fitting or scoring. The 453,115 target-panel assignments and 8,777,580
ordered comparisons reuse participants. For uncertainty we deleted
each participant once, removing all their sessions and all their roles.
Each deletion recomputed the four folds, training scales, pooling and
all eligible panel choices. We used a stratified jackknife centered
within group and the original estimate ± 1.959963984540054 standard
errors. These intervals condition on the four acquisition groups.
They do not quantify variation across new sites.

## Audit and reproduction

The [published verifier](https://github.com/alovladi007/CERBRO-OS/blob/98b08c70323ac55a5ba03435b17baf51d0e15cfe/scripts/connectome_calibration.py)
confirmed the original 15 baseline, model and mismatched losses.
Independent centered-output fits and direct conditional panel calculations
agreed. Changing held fMRI left predictions unchanged. Shifting all
predictions by a common vector left the calibrated errors unchanged.
Six small generated cases checked all admissible panels exhaustively.
The [tests](../tests/test_connectome_calibration.py) also exercised
changed prior losses, invalid records, duplicate measurements, excluded
participants, unequal groups and zero jackknife variation.

Two fresh processes returned zero with identical
[aggregate JSON](CONNECTOME-CALIBRATION-RESULTS.json), 10,924 bytes.
SHA-256 was `525f7fe6fcdba2f7e5a7f6f127a32ba98a037e89d05c14777029fb8eb18af7ff`.
Both passed the operator’s peak RSS limit below 180 MiB and CPU limit
of 180 seconds. Precise resource measurements were unavailable.

Use an isolated Linux environment with CPython 3.12.16, NumPy 2.3.5
and SciPy 1.17.0. Set `CPU` to one available CPU, `STATE_REPLAY_DIR` to
the absolute canonical path of the approved private archive directory and
`OUT` to an empty owner-only directory outside the checkout. Run offline.
Keep the aggregate private until both exits, sizes, hashes and controls
are checked.

```sh
set -eu
set -C
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 MALLOC_ARENA_MAX=2
lock=076bda6762f901b17c184b5489485c91248cc6916739a2a95fa221c781151128
taskset -c "$CPU" python -I -B tests/test_connectome_calibration.py
test "$(python -I -B scripts/connectome_calibration.py lock)" = "$lock"
for i in 1 2
do
  taskset -c "$CPU" python -I -B scripts/connectome_calibration.py audit "$STATE_REPLAY_DIR" \
    --code-sha256 "$lock" > "$OUT/calibration-$i.json" 2> "$OUT/calibration-$i.log"
done
cmp "$OUT/calibration-1.json" "$OUT/calibration-2.json"
cmp "$OUT/calibration-1.json" docs/CONNECTOME-CALIBRATION-RESULTS.json
```

New analysis of processed connectivity estimates from Wirsich et al.,
[Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Acquisition dates, local reference availability, person identity across
sites and anatomical registration are unverified. Motion, montage,
processing choices and population differences could all matter. The
study cannot validate raw image preprocessing, establish a neural
mechanism or support clinical decisions.
