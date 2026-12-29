# Which sleep epochs did the amplitude screen remove?

The common screen excluded **2,856 of 42,691 rated epochs (6.69%)**. The fraction excluded varied substantially by reference stage, from **0.61% in stages 3 and 4** to **28.26% in wake**. On 2,100 excluded epochs the horizontal eye channel alone was outside the allowed range. These measurements describe the screen's behavior. They do not determine whether those recordings were unusable.

The [published plan](https://github.com/alovladi007/CERBRO-OS/blob/9aae8bc4b637844dee83be738d39fc8010d762ec/docs/SLEEP-COVERAGE-PLAN.md) fixed this secondary analysis before the new counts were measured. The [original Sleep Telemetry comparison](SLEEP-TELEMETRY-PLAN.md), [reader](SLEEP-TELEMETRY-VIEWER.md) and [repeatability results](SLEEP-REPEATABILITY-RESULTS.md) were known. No new recordings or participants entered the analysis. The operator did not fit a model or predict a stage on any excluded epoch.

## Who and what entered the denominator?

The 44 recordings from 22 people contained 45,446 complete 30-second epochs plus 430 trailing seconds. Removing 2,672 unknown or uncovered intervals and 83 movement intervals left 42,691 epochs with a technician stage. The amplitude screen then retained 39,835. The 95% participant bootstrap interval for overall loss was 4.91% to 8.77%.

| Reference stage | Rated | Excluded | Retained | Loss rate (95% interval) | Share before → after |
| --- | ---: | ---: | ---: | ---: | ---: |
| Wake | 4,423 | 1,250 | 3,173 | 28.26% (21.66–36.54) | 10.36% → 7.97% |
| Stage 1 | 3,653 | 266 | 3,387 | 7.28% (3.75–12.08) | 8.56% → 8.50% |
| Stage 2 | 19,851 | 254 | 19,597 | 1.28% (0.59–2.28) | 46.50% → 49.20% |
| Stages 3 and 4 | 6,415 | 39 | 6,376 | 0.61% (0.33–0.91) | 15.03% → 16.01% |
| REM | 8,349 | 1,047 | 7,302 | 12.54% (7.77–18.71) | 19.56% → 18.33% |

The primary composition measure was **3.68 percentage points** (95% interval 2.71 to 4.94). This total variation distance is half the sum of the absolute changes in the five stage shares. For example, stage 2 accounted for more of the retained dataset despite losing 254 epochs. The much larger losses in wake and REM changed the denominator.

## Which channels failed together?

Both classifiers used the same gate on two EEG leads and horizontal EOG. The fixed limits were 1 through 1,000 µV peak to peak, inclusive with 10⁻⁹ µV numerical tolerance. The table groups each epoch once by the exact combination outside the range.

| Outside the limits | All complete epochs | Rated epochs |
| --- | ---: | ---: |
| None | 40,160 | 39,835 |
| Fpz-Cz only | 53 | 50 |
| Pz-Oz only | 367 | 343 |
| Both EEG leads only | 28 | 24 |
| EOG only | 2,253 | 2,100 |
| Fpz-Cz and EOG | 76 | 62 |
| Pz-Oz and EOG | 148 | 122 |
| All three | 2,361 | 155 |

The all-complete column includes **2,430 out-of-range epochs without an eligible stage**. The original label screen already removed them. Counting them again would inflate the reported amplitude exclusions.

Among the 2,856 rated exclusions, EOG alone accounted for 2,100 (73.53%), EEG alone for 417 and their co-occurrence for 339. Fpz-Cz was below range 75 times and above range 216 times. For Pz-Oz these counts were 74 and 570. For EOG they were 75 and 2,364. A single epoch can contribute to multiple channel totals. Neither a high nor a low span identifies its cause. No alternative threshold or channel gate was tested.

## Did coverage loss recur for the same people?

All 22 people had some rated epochs removed on both nights. To describe how much recurred, take the **smaller** of a person's two nightly loss fractions and average over people. As a comparison, pair one recording slot with the opposite slot from every other person and average the same minimum across those 462 links.

| Measure | Estimate | 95% participant bootstrap interval |
| --- | ---: | ---: |
| Same person, mean smaller fraction | 5.03% | 3.52% to 6.78% |
| Different people, mean smaller fraction | 3.91% | 2.79% to 5.22% |
| Same minus different | +1.12 points | +0.35 to +2.04 points |

A positive difference describes more recurring loss within participants in this cohort. It does not locate simultaneous events or establish a personal trait. Every different-person link reuses one of the 44 recordings on each side. All 10,000 resamples at seed 824 kept participant pairs intact, excluding links between copies of the same person. Direct indexing checked the participant weights. Intervals are linear percentile limits without multiplicity adjustment. Two recordings per person cannot separate differences in stage mix, duration, recording conditions or measurement variability.

## Could the original comparison change direction?

The [published pooled counts](../web/lib/sleep-telemetry-evidence.mjs) give **30,185** agreements for EEG plus EOG versus **29,541** for EEG alone among retained epochs. Adding EOG corrected 2,366 decisions and lost 1,722. A hypothetical net deficit of 644 among excluded epochs would cancel that pooled gain. This amounts to **22.55% of the 2,856 exclusions**. There are no predictions from which to estimate such a deficit.

| Measure | Observed on retained epochs | Outer bounds if all rated epochs counted |
| --- | ---: | ---: |
| EEG agreement, pooled | 74.16% | 69.20% to 75.89% |
| EEG plus EOG agreement, pooled | 75.78% | 70.71% to 77.40% |
| Gain, pooled | +1.62 points | −5.18 to +8.20 points |
| Gain, equal weight per person | +1.48 points | −6.10 to +8.86 points |

For a pooled gain, divide the retained net plus or minus the number excluded by the total rated count. The same arithmetic applies within each stage. For stages 3 and 4 the retained net of +62 exceeds all 39 exclusions, keeping those bounds positive (+0.36 to +1.57 points). In every other stage the bounds include zero.

For the original equal-person measure, the average fraction excluded was 6.61%. Each person's retained and rated counts can differ. The operator bounded how much the retained decisions could contribute after changing those denominators. It allocated the fixed stage-level corrections and losses to the largest and smallest weights allowed by retained counts, checked the allocations against an expanded list of weights, and intersected two ranges using the published mean as an additional constraint. It then allowed the excluded observations to contribute in either direction. The [plan](SLEEP-COVERAGE-PLAN.md) defines the exact rational calculations.

These hypothetical ranges have no confidence level. In particular, some equal-person endpoints may be unattainable because the retained allocations relax joint constraints. The original retained comparison stands. Its direction over **all** rated epochs remains unresolved. The unknown and movement categories have no reference stage for this calculation.

## Reproduction

The [frozen operator](https://github.com/alovladi007/CERBRO-OS/blob/82e0eb91eaf78261bdf58e5c04d78ecaefc02471/scripts/sleep_coverage.py) streamed selected native int16 channels at 100 Hz, regrouping three ten-second records per epoch. It checked amplitude decisions using both calibrated samples and widened integer extrema times the scale, checked interval labels independently and reconciled all 27 low/pass/high combinations. Earlier stage supports, pairings and correctness margins had to match. No treatment variable, individual output or new classifier was used.

The [11 tests](../tests/test_sleep_coverage.py) require only generated controls and the public repository. Use Linux CPython 3.12, NumPy 2.3.5 and one numerical thread.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 MALLOC_ARENA_MAX=1
export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 NUMEXPR_NUM_THREADS=1
"$PYTHON" -I -B tests/test_sleep_coverage.py
```

The following separate commands are for authorized operators with verified private caches. Use canonical, private, separate directories outside the checkout. Only the public checksum index is needed from the Cassette cache.

```sh
set -euC
umask 077
for trial in 1 2
do
    "$PYTHON" -I -B scripts/sleep_coverage.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/coverage-$trial.json"
done
cmp "$PRIVATE/coverage-1.json" "$PRIVATE/coverage-2.json"
cmp "$PRIVATE/coverage-1.json" docs/SLEEP-COVERAGE-RESULTS.json
```

Both fresh processes exited successfully on December 29, 2026. Elapsed times were 28.929 and 36.588 seconds. CPU times were 27.024 and 20.122 seconds. The cumulative peak resident memory after each run was 32,168 and 32,172 KiB respectively, below the 163,840 KiB ceiling.

The two files matched byte for byte. The original 9,045-byte [aggregate receipt](SLEEP-COVERAGE-RESULTS.json) has SHA-256 `c813d6a20f555d551a1741d991ee8778982d26535dee986d3c8cd0aff3a203c4`. The operator SHA-256 is `910f02f8d8bee704ce351d20d99e95120cc653f9ce0ac43388cffca7414902fd`. No recording, individual estimate, intervention or epoch sequence is included.

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, [DOI 10.13026/C2X676](https://doi.org/10.13026/C2X676), [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/). The findings describe a historical research dataset and provide no basis for clinical use.
