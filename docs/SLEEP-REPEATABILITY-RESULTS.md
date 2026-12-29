# How much did sleep classifier agreement change between recordings?

The same checkpoint’s agreement with historical technician ratings differed by **7.07 percentage points** on average between two recordings from the same participant. With the recordings paired across different participants, the average gap was **8.10 points**. The estimated difference of **+1.03 points** has a 95% participant bootstrap interval of **−0.81 to +2.92**. These recordings leave it uncertain whether agreement is systematically closer within a person.

The [secondary plan](https://github.com/alovladi007/CERBRO-OS/blob/a197d9f4bce929291a52a943cb1f186f350f6912/docs/SLEEP-REPEATABILITY-PLAN.md) was published before computing the paired estimates. The [original transfer](SLEEP-TELEMETRY-PLAN.md) and [checkpoint reload results](SLEEP-CHECKPOINT-RESULTS.md) were known. This analysis preserves the original pooled agreement of **30,185 out of 39,835 retained epochs (75.78%)** and adds no recordings or participants.

## The paired comparison

For each of 44 recordings, calculate the fraction of retained 30-second epochs on which the combined EEG and horizontal EOG classifier matched the reference stage. Take the absolute difference between two recording scores, without aligning epochs across recordings. The two slots follow the release keys. They are used only to construct symmetric pairings.

| Full-recording measure | Estimate in percentage points | 95% participant bootstrap interval |
| --- | ---: | ---: |
| Mean gap for 22 same-person pairs | 7.07 | 4.76 to 9.49 |
| Mean gap for 462 different-person pairs | 8.10 | 5.76 to 10.36 |
| Different-person minus same-person gap | +1.03 | −0.81 to +2.92 |

One recording from each person was paired with the other slot of every different person. Each recording appears 21 times in this comparison. These 462 links reuse the same 44 recordings. Each participant has equal weight in the matched mean. Longer recordings contribute more observations to the original pooled accuracy.

Removing one participant pair at a time left the contrast positive in all 22 omissions, ranging from +0.52 to +1.39 points. No deletion gave a zero or negative contrast. This checks the influence of a single pair. Resampling the whole cohort allows several influential pairs to be absent together and yields a wider range that crosses zero.

## Sensitivity to the mix of stages

A recording with more time in an easier stage could have higher agreement even at unchanged stage-specific recall. As a sensitivity analysis, each of the five reference stages receives one fifth of the weight. A stage needs at least one retained reference epoch for recall to be observed. There was support in **219 of 220** recording-stage combinations and on both nights in **109 of 110** person-stage combinations. All 22 pairs remain in the analysis. An absent stage contributes the full range from zero to perfect recall for that stage. Few examples can still make an observed recall noisy.

| Equal-stage measure | Lower bound | Bootstrap interval for lower endpoint | Upper bound | Bootstrap interval for upper endpoint |
| --- | ---: | ---: | ---: | ---: |
| Same-person gap | 4.79 | 2.73 to 7.12 | 5.70 | 3.30 to 8.37 |
| Different-person gap | 6.17 | 4.85 to 7.62 | 7.03 | 5.31 to 8.92 |
| Difference | +0.47 | −2.03 to +2.65 | +2.24 | +0.18 to +4.67 |

All entries are percentage points. The lower contrast subtracts the **upper** matched gap from the **lower** mismatched gap. The upper contrast uses the opposite endpoints. The calculations use unrounded values. Reusing the same recordings can make these bounds conservative. The range +0.47 to +2.24 describes missing stage support in this sample. The bootstrap intervals describe sampling variability in each endpoint separately. They have no simultaneous coverage guarantee, and the lower endpoint’s interval still includes zero.

## What the checks can establish

The operator verified the original checkpoint SHA-256, reproduced the [entire previous receipt](SLEEP-CHECKPOINT-RESULTS.json) byte for byte and matched the two numerical solutions and independent scalar predictions on all retained epochs. It checked slot completeness, calibrated inputs, exclusions, confusion matrices and invariance to reversing both slots globally. Exact fraction arithmetic verified the observed means and deletion signs.

Each of 10,000 bootstrap draws at seed 823 sampled 22 entire participant pairs with replacement. Copies of the same original code were excluded from mismatched links, even if drawn in different positions. Direct indexing and participant multiplicities agreed. The 2.5th and 97.5th linear percentiles use the same draws for each measure.

All estimates condition on this fitted model, these recordings and the original exclusions. Two recordings cannot separate changes in recording conditions, duration, stage composition, technician ratings or the participant. Serially clustered epochs supply no independent replications of people. No treatment labels were analyzed. The results cannot establish device reliability, clinical utility, participant identity, or performance on a future recording. Distinct source digests cannot exclude overlapping individuals across studies.

## Reproduction and resources

The [published operator](https://github.com/alovladi007/CERBRO-OS/blob/716b367e4bf9e0b3d046a7a8c522289f3f846519/scripts/sleep_repeatability.py) used Linux CPython 3.12, NumPy 2.3.5, SciPy 1.17.0 and one numerical thread. The [generated tests](../tests/test_sleep_repeatability.py) also use public reference bytes and require no recordings.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 MALLOC_ARENA_MAX=1
export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 NUMEXPR_NUM_THREADS=1
"$PYTHON" -I -B tests/test_sleep_repeatability.py
```

Only authorized operators with the existing verified private caches can recompute the paired estimates. Supply separate canonical private directories outside the checkout for the Cassette index and features, Telemetry inputs, anonymous temporary checkpoint and fresh receipts. Use the pinned environment and run serially.

```sh
set -euC
umask 077
for trial in 1 2
do
    "$PYTHON" -I -B scripts/sleep_repeatability.py "$CASSETTE" "$TELEMETRY" "$SCRATCH" > "$PRIVATE/repeat-$trial.json"
done
cmp "$PRIVATE/repeat-1.json" "$PRIVATE/repeat-2.json"
cmp "$PRIVATE/repeat-1.json" docs/SLEEP-REPEATABILITY-RESULTS.json
```

Both fresh processes exited successfully. Elapsed times were 87.530 and 70.929 seconds. User plus system CPU times were 75.368 and 65.931 seconds. The cumulative peak across child processes was 250,604 KiB, below 262,144 KiB. The log does not provide separate peak measurements for each run.

The two 3,139-byte files matched exactly. The unchanged [group receipt](SLEEP-REPEATABILITY-RESULTS.json) has SHA-256 `06b0726d2f517c3b5f0dd581629faaf84ea26948ca9b681644ca2d4e4d3bbf6c`. The operator SHA-256 is `cc3c36b88258e7f3d2bd1d58ed3f315196ef7e75b53eca9be2509a4d7c1e3827`. No individual scores, per-recording counts, identities or model weights are released.

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, [DOI 10.13026/C2X676](https://doi.org/10.13026/C2X676), [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/).
