# Why the eye channel helped by different amounts in two sleep studies

Adding horizontal eye movement (EOG) to EEG increased agreement with the historical technician ratings by **2.10 percentage points in Sleep Cassette** and **1.62 points in Sleep Telemetry**. The difference of **−0.48 points** conceals two larger changes. The mix of reference stages contributed **+5.82 points** and the changes in gain within stages contributed **−6.30 points** when averaged over both orders of calculation.

Wake illustrates why the mix matters. Wake represented 68.36% of retained Cassette epochs and 7.97% of retained Telemetry epochs. The combined model gained 0.47 points on wake in Cassette and lost 11.85 points on wake in Telemetry. Giving each Telemetry stage its Cassette share while keeping Telemetry recall fixed changes the estimated gain from **+1.62 to −7.27 points**. No study observed that hypothetical mixture. These calculations cannot predict the result at a third site.

## Inputs and denominator

The [plan](https://github.com/alovladi007/CERBRO-OS/blob/f2e13d85f91a1b906c53a2e642bcdd9e752a668c/docs/SLEEP-TRANSFER-MIX-PLAN.md) fixed this comparison after the underlying aggregate results were known. The [Cassette linear study](SLEEP-LINEAR-RESULTS.md) predicted held-out folds from 153 nights and 78 people. The [Telemetry study](SLEEP-TELEMETRY-PLAN.md) refit on all Cassette development data and evaluated 44 nights from 22 people. The two studies differ in model training, recording conditions and participants. Their public summaries cannot establish whether any people overlapped. This calculation adds no recordings.

Each retained 30-second epoch contributes equally. In Cassette, the combined model corrected 17,752 EEG errors and lost 9,177 correct decisions, a net of 8,575 across 408,916 epochs. In Telemetry it corrected 2,366 and lost 1,722, a net of 644 across 39,835 epochs. Longer recordings carry more weight. The original analyses that weight people equally give +2.04 and +1.48 points, respectively. Those analyses and their uncertainty intervals remain separate. Aggregate counts do not support participant resampling for this new comparison.

## Exchanging the stage shares

For each reference stage, divide corrections minus losses by all retained epochs of that stage. Weight these gains using the proportions of stages from either study. All gains and differences in the tables are percentage points. The sleep context keeps the original reference-defined interval with 30-minute margins. Numbers are rounded after calculation.

| Stage-specific gains | Stage shares | Full recordings | Sleep context |
| --- | --- | ---: | ---: |
| Cassette | Cassette, observed | +2.10 | +3.66 |
| Cassette | Telemetry | +4.86 | +4.82 |
| Telemetry | Cassette | −7.27 | −2.31 |
| Telemetry | Telemetry, observed | +1.62 | +1.63 |
| Cassette | Equal across five stages | +3.60 | +3.46 |
| Telemetry | Equal across five stages | +0.18 | +0.12 |

Replacing the stage shares first means moving from +2.10 through +4.86 to +1.62 points. Replacing the within-stage gains first moves from +2.10 through −7.27 to +1.62. The average of the two paths allocates the interaction evenly. It describes the two sets of measurements without assigning a cause.

| Scope | Order of replacement | Stage composition | Gains within stages | Telemetry minus Cassette |
| --- | --- | ---: | ---: | ---: |
| Full | Shares first | +2.76 | −3.24 | −0.48 |
| Full | Gains first | +8.88 | −9.36 | −0.48 |
| Full | Average | **+5.82** | **−6.30** | **−0.48** |
| Context | Shares first | +1.16 | −3.19 | −2.03 |
| Context | Gains first | +3.93 | −5.97 | −2.03 |
| Context | Average | **+2.54** | **−4.58** | **−2.03** |

The context subset included 194,374 Cassette epochs with 7,114 net corrections and 39,741 Telemetry epochs with 646 net corrections. Only wake epochs fell outside this subset. Its selection depends on reference sleep boundaries, so it cannot represent an independent prospective test.

### Contributions by stage on full recordings

| Stage | Cassette share | Telemetry share | Cassette gain | Telemetry gain | Composition contribution | Within-stage contribution |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wake | 68.36% | 7.97% | +0.47 | −11.85 | +3.44 | −4.70 |
| Stage 1 | 5.25% | 8.50% | +4.77 | −0.94 | +0.06 | −0.39 |
| Stage 2 | 16.90% | 49.20% | +6.71 | +0.51 | +1.16 | −2.05 |
| Stages 3 and 4 | 3.19% | 16.01% | −0.35 | +0.97 | +0.04 | +0.13 |
| REM | 6.30% | 18.33% | +6.40 | +12.20 | +1.12 | +0.71 |

For a stage, the composition term multiplies the share difference by the mean of both gains. The within-stage term multiplies the gain difference by the mean of both shares. The [machine-readable report](SLEEP-TRANSFER-MIX-RESULTS.json) includes the corresponding stage contributions for the context subset and stores all rates as fractions.

## What the excluded epochs leave unknown

The [coverage audit](SLEEP-COVERAGE-RESULTS.md) counted 42,691 rated Telemetry epochs. There were no predictions for the 2,856 rejected by the amplitude screen. Holding the Cassette study fixed, allow every excluded decision to contribute anywhere from one lost to one corrected prediction. Recompute the Telemetry stage proportions over all rated epochs. The 2,672 unscored and 83 movement epochs lack eligible ratings and remain outside the analysis.

| Full-recording quantity | Retained epochs | Possible range over all rated Telemetry epochs |
| --- | ---: | ---: |
| Telemetry gain | +1.62 | −5.18 to +8.20 |
| Telemetry minus Cassette | −0.48 | −7.28 to +6.10 |
| Telemetry gain at Cassette shares | −7.27 | −25.80 to +15.66 |
| Average composition contribution | +5.82 | −4.74 to +14.00 |
| Average within-stage contribution | −6.30 | −18.93 to +8.49 |

Every range includes zero. Even the direction of the all-rated difference remains unresolved. These limits describe missing decisions and have no confidence level. Adding the two lower bounds or the two upper bounds would combine potentially incompatible assignments. The code enumerates all 32 combinations of stage extremes and checks each range separately using the signs of its coefficients.

## Inspect the comparison in the app

Choose **Research laboratories → Compare sleep studies** at `/app/#research-labs/sleep-transfer`. Start with the two observed mixes. Apply Cassette shares to both studies, then try Telemetry shares or give the five stages equal weight. Each selection keeps the measured stage gains fixed within the chosen recording scope. Compare the result with the full-recording and context tables above.

The [browser calculation](../web/lib/sleep-transfer.mjs) uses a separate implementation with numerical checks against both sources. The browser and Python results agreed within 10⁻¹² on 104 values across the retained analyses and the five pairs of limits. The browser verifies the serialized evidence objects and offline receipts. The Python operator instead pins the complete input files, so the JavaScript module digests identify different byte sequences.

## Offline reproduction

The [operator](../scripts/sleep_transfer_mix.py) requires only Python's standard library. It reads the five byte-pinned releases without executing JavaScript or loading any recordings. It verifies the paired counts against both confusion matrices, the context subsets, the [checkpoint](SLEEP-CHECKPOINT-RESULTS.md), the [Cassette stage totals](SLEEP-LINEAR-STAGES-RESULTS.md) and the coverage ledger. It uses exact fractions for all new calculations and compares earlier floating point summaries within 10⁻¹².

```sh
set -eu
scratch=$(mktemp -d)
for run in 1 2
do
  python3 -I -B scripts/sleep_transfer_mix.py > "$scratch/run-$run.json"
done
cmp "$scratch/run-1.json" "$scratch/run-2.json"
cmp "$scratch/run-1.json" docs/SLEEP-TRANSFER-MIX-RESULTS.json
python3 -I -B tests/test_sleep_transfer_mix.py
```

Two fresh CPython 3.12.16 processes produced identical 7,039-byte files on December 30, 2026. The SHA-256 digest including the final newline is `ce73fd9fe5cecc3b6936164c0c747cab242eeb15fb5edf8118fac5af03d2b162`. The [tests](../tests/test_sleep_transfer_mix.py) include changed inputs, reversed studies, single-component controls and all 243 assignments in a small mathematical example. These checks establish arithmetic reproducibility. They do not reproduce model training or evaluate new recordings.

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/). Research use only.
