# Sleep-stage changes and model disagreement

Adding the eye channel improved agreement in stable periods and reduced agreement immediately after a technician-rated stage change. The [analysis plan](SLEEP-TRANSITIONS-PLAN.md) at `cdc3da6a38cccd5ef232b1c7391f41603b5a4868` preceded this secondary analysis. We already knew the original transfer results. No thresholds were selected using these comparisons.

## Does the additional channel help?

Each person contributed the same weight. For each of 22 participants we combined both nights, measured accuracy with EEG and horizontal EOG minus accuracy with EEG alone within each group, then subtracted the stable estimate from the change estimate. The 95% percentile intervals use 10,000 paired participant draws at seed 819. A second calculation applied the draw frequencies as weights and checked all bootstrap replicates.

| Comparison | Mean difference in percentage points | 95% interval |
| --- | ---: | ---: |
| Stage changed | −1.91 | −3.65 to −0.23 |
| Stage stayed the same | +1.82 | +0.52 to +3.33 |
| Change minus stable, primary comparison | −3.74 | −5.18 to −2.38 |

The contrast is calculated before rounding. Each person had both stable and changed stages. Neither nights nor adjacent epochs were treated as independent people. The effect depends on the particular models, recordings and reference ratings. Reference stages and their frequencies differ between groups. This design cannot isolate the effect of a treatment or a recording protocol.

## Accounting for every rated epoch

The model inputs and files were independently rechecked. The four source fits used 408,916 retained epochs on 153 Sleep Cassette nights. The external Sleep Telemetry recordings contained 45,446 complete 30-second windows and 430 trailing seconds across 44 nights. Exclusions comprised 2,672 unknown windows, 83 movement windows and 2,856 amplitude exclusions. All 39,835 retained windows contribute below. A gap or a night boundary breaks adjacency.

| Technician ratings | Epochs | EEG errors | EEG and EOG errors | Both correct | Corrected | Lost | Both wrong |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Changed | 4,364 | 1,819 (41.68%) | 1,877 (43.01%) | 2,188 | 299 | 357 | 1,520 |
| Stable | 34,041 | 8,016 (23.55%) | 7,350 (21.59%) | 24,761 | 1,930 | 1,264 | 6,086 |
| No usable predecessor | 1,430 | 459 (32.10%) | 423 (29.58%) | 870 | 137 | 101 | 322 |

Here an epoch carries the same weight as any other epoch. Longer nights therefore count more. Across the three groups EOG gained 2,366 correct predictions and lost 1,722, for a net gain of 644. A gain of 666 in stable stages outweighed a loss of 58 at changes and a gain of 36 in unpaired epochs. Counting corrections alone would overstate the result.

## Reproduction and access

Follow the [preparation and scoring instructions](SLEEP-TRANSITIONS-PLAN.md). The original Telemetry report was reproduced separately in full. The transition analysis checked the four published confusion matrices, each stage's paired outcomes and independent numerical solvers. MNE read the target channels and annotations independently. The compact aggregate JSON has SHA-256 `6b1467ec0547a35661a279cb71ee4cdc848b0d1a4c4587e5c65f51996de9b185`. The indented Python CLI output with a final newline has SHA-256 `1df384469c6d39c8a4bb1763e1e7aa92485be9af847fb4cd3625c403a0e6e3ff`.

Open **Research laboratories → Sleep and circadian rhythms → Explore stage changes**. Choose any of the 25 ordered pairs and compare model predictions in each reference context. The release includes an unobserved REM to deep-sleep cell. The app shows an undefined rate for it. The public export contains all group counts and intervals. It omits participant-level rows, fitted weights and signals. The browser checks pooled arithmetic and the release digest. Recomputing the intervals requires authorized data.

These results reuse the existing test group. Labels define the groups after scoring. The exploratory comparison describes errors after the fact. The findings do not establish clinical performance or independent replication by an external team.

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, DOI 10.13026/C2X676, ODC Attribution 1.0.
