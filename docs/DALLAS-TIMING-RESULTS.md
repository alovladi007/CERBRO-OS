# Dallas follow-up timing and apparent forecast error

Matching each person's realized MRI interval to their own history changed
mean absolute error by **−0.002581 parts per thousand of baseline
intracranial volume** compared with using other participants' intervals.
The paired 95% interval was **−0.014828 to +0.009561**. This primary
comparison leaves the direction uncertain. The corresponding descriptive
recall result was −0.020156 words, with a 95% interval from −0.094348
to +0.048461.

**Only the 4.5-year horizon was available when the forecasts were issued.**
Both comparisons using actual follow-up intervals use information
learned later. They measure sensitivity to hindsight. They cannot
establish an improvement available to someone forecasting at wave two.

## Why compare other people's intervals?

The original forecasts applied annual rates to 4.5 years. Actual
follow-up occurred after a median of 5.08 years for MRI and 5.305 years
for recall. Replacing the fixed horizon with an observed interval
changes two things. It uses the later distribution of intervals and
it matches each interval to a particular person. To separate those
effects, we also applied every other observed participant's interval
to each recipient, within the same outcome. The recipient kept their
own age, baseline measurements, fitted rate and follow-up outcome.

| Analysis group | People with measurements and intervals | Missing outcome | Ordered mismatches |
| --- | ---: | ---: | ---: |
| Hippocampal volume, primary | 69 of 108 | 39 | 4,692 |
| Delayed recall, descriptive | 74 of 108 | 34 | 5,402 |

Each mismatch pairs distinct people. Equal interval values are allowed.
The number of ordered assignments describes the negative control. The
unit of uncertainty is a participant. The two outcomes share 67 people.
This reanalysis adds no participants to the [original study](DALLAS-FORECAST-RESULTS.md)
or [common follow-up sensitivity](DALLAS-COMPLETE-CASE-RESULTS.md).

## What changed?

The following table gives mean absolute error minus the error of
carrying forward the wave-two measurement. Negative values favor the
fitted rate model over that persistence rule. MRI units throughout are
parts per thousand of the person's wave-one intracranial volume. The
same model and recipient data are used down each column.

| Horizon used for scoring | MRI | Recall (words) |
| --- | ---: | ---: |
| Issued 4.5-year horizon | −0.074644 | −0.130326 |
| Own realized interval, hindsight | −0.074149 | −0.052949 |
| Other participants' intervals, hindsight | −0.071567 | −0.032793 |

The next comparisons subtract the second timing choice from the first.
Persistence cancels because its prediction is the same at every horizon.
Numbers in brackets are paired 95% participant bootstrap intervals.

| Timing contrast | MRI | Recall (words) |
| --- | ---: | ---: |
| Own minus other intervals | −0.002581 [−0.014828, +0.009561] | −0.020156 [−0.094348, +0.048461] |
| Other intervals minus issued | +0.003077 [−0.001697, +0.011947] | +0.097532 [+0.029513, +0.165733] |
| Own interval minus issued | +0.000495 [−0.010439, +0.015924] | +0.077377 [−0.034518, +0.181674] |

For recall, applying other people's intervals increased error relative
to the issued horizon. The interval for that descriptive contrast is
entirely positive. Both the personal matching contrast and the overall
change from the issued forecast include zero. These are separate
comparisons. The first two point contrasts sum to the third before
rounding. Each displayed estimate rounds independently to six decimals,
which can leave a difference of 0.000001. Interval endpoints cannot
be added.

## Issue time, controls and uncertainty

The [published timing protocol](https://github.com/alovladi007/CERBRO-OS/blob/13519405ff80e05cd3b70abe6edf6e62ed9c7f71/docs/DALLAS-TIMING-PLAN.md)
was specified with the earlier results known. Both earlier aggregate
reports were reproduced byte for byte before the new analysis. The
fixed split assigned all 464 roster members, 278 to development and
186 to evaluation. Complete early histories and age and timing checks
left 154 and 108 respectively. Later attendance did not select these
groups.

We estimated early annual change from age, earlier recall and MRI
measurements in development, retaining the original ridge penalty,
scaling and intercept. We froze raw rates using wave-two history for
all 108 evaluation participants before scoring later outcomes or using
realized intervals. Each rate was applied to the selected duration
before clipping recall predictions to 0–12 words and MRI predictions
to 0–1,000. We did not reconstruct rates from clipped forecasts.

Each of 5,000 draws independently sampled whole development and
evaluation histories with replacement. Both endpoints used the same
draws. The model was refit, including centers and scales. Each directed
pair of distinct observed people received weight proportional to the
product of their evaluation multiplicities. All copies of the recipient
were excluded from their donor set. Identical donor and recipient
margins were used for the three arms. Contrasts were formed within each
draw before taking the 2.5th and 97.5th linear percentiles.

The independent augmented least-squares fit and explicit ordered pair
sum agreed with the point calculation and the first ten refits. The
issued forecasts and original error differences reconciled. The
persistence rule was invariant to elapsed time, and replacing all
durations with 4.5 years gave zero timing contrasts within the
prespecified tolerances.

## Limits and credit

These retrospective comparisons condition on available outcomes at one
site. We kept every observed outcome of the relevant type and imputed
none. The available data cannot resolve selective participation,
differences in study schedules, repeated testing, scanner changes or
when curated measurements were available. MRI and cognitive assessments
need not have taken place on the same date. The control breaks the
personal interval match without establishing exchangeability. It gives
no causal effect or permutation test. There is no adjustment for multiple
comparisons, evidence of equivalence, independent site or clinical
validation.

Credit Dallas Lifespan Brain Study participants and
[Park DC et al.](https://doi.org/10.1038/s41597-025-04847-7).
The authors describe institutional review and separate consent for open
access and future analyses. The [v1.3.0 OpenNeuro release](https://doi.org/10.18112/openneuro.ds004856.v1.3.0)
supplies the roster, dictionary and structural volumes. Its mislabeled
episodic workbook remains blocked. The [source amendment](DALLAS-FORECAST-AMENDMENT.md)
uses only the [v1.2.0 episodic workbook](https://doi.org/10.18112/openneuro.ds004856.v1.2.0)
for delayed recall. These snapshots describe the same study under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

## Reproduce offline

Two fresh processes of the [published verifier](https://github.com/alovladi007/CERBRO-OS/commit/73284f91d88bca887b7b1aa2a281d5122ab40f04)
exited successfully with identical [aggregate receipts](DALLAS-TIMING-RESULTS.json).
SHA-256 was `ba597b18edb8e54d29062b736e9eb23ba78204aa25e6517297fa72eb48a087fd`.
Runtime was 12.933 and 14.886 seconds with peak RSS of 63,316 and
63,304 KiB, within the 163,840 KiB limit.

Use CPython 3.12.16 and NumPy 2.2.6 on Linux with one allowed CPU.
Set `DALLAS` to the existing approved owner-only cache of nine objects,
and `OUT` to an empty, owner-only directory outside Git. No source
transfer is required. Run generated controls first. Withhold both
endpoints on failure or disagreement.

```sh
set -eu
set -C
umask 077
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
export MALLOC_ARENA_MAX=2
lock=cc56214f81f8aaf62841341118ac6b4c2122cabec12dae03605639547f91c5e3
taskset -c "$CPU" python -I -B tests/test_dallas_timing.py
test "$(python -I -B scripts/dallas_timing.py lock)" = "$lock"
for i in 1 2
do
  taskset -c "$CPU" python -I -B scripts/dallas_timing.py audit "$DALLAS" \
    --code-sha256 "$lock" > "$OUT/timing-$i.json" 2> "$OUT/timing-$i.log"
done
cmp "$OUT/timing-1.json" "$OUT/timing-2.json"
cmp "$OUT/timing-1.json" docs/DALLAS-TIMING-RESULTS.json
```

Check both resource logs before relying on a replay. The report
contains no participant rows, individual intervals, forecasts, donor
assignments or bootstrap vectors.
