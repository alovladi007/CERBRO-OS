# Sharing context in a sleep review queue

**At equal displayed signal duration, grouping uncertain epochs covered 18.96% of model disagreements with historical ratings per person. Taking the same priorities in rank order covered 9.59%.** The paired difference was **+9.37 percentage points** with a 95% participant bootstrap interval of **+7.92 to +10.94**. Coverage increased for all 22 people. Mean yield fell from 53.36% to 48.60%. Even the grouped queue missed 7,886 of 9,650 disagreements.

This [prespecified secondary comparison](https://github.com/alovladi007/CERBRO-OS/blob/c6a9324fd499d761ee98706117b7853379da62c0/docs/SLEEP-CONTEXT-BUDGET-PLAN.md) uses the same 44 Sleep Telemetry recordings and fitted methods as the [earlier queue study](SLEEP-REVIEW-BUDGET-RESULTS.md). Those results were known before this question was specified. No human reviewer inspected these selections. The experiment measured displayed signal duration under a cost assumption. Human effort, technician mistakes, corrections, time saved and clinical utility remain unknown.

## What changed when neighboring epochs counted

Each explicitly selected focal epoch requires its preceding and following 30 seconds from the same recording. Exclusions, missing epochs and recording boundaries break continuity. An epoch displayed for context alone earns no credit. Overlap costs once. An episode is a maximal continuous run of displayed signal, with no additional charge for starting a new episode.

For each night, divide the number of retained epochs by ten and round down. The two primary queues each spent exactly this many displayed epochs within each night. Across all nights, both displayed **3,963 epochs**, or **33 hours, 1 minute and 30 seconds**. Ranking in order left 2,306 of those positions for context only. Packing reduced that number to 352, freeing 1,954 positions for additional focal selections. It also reduced separate episodes from 1,153 to 176. The additional focal selections could require additional human judgments. Equal signal duration cannot establish equal labor.

| Rule | Mean coverage | Mean yield | Focal selections | Displayed epochs | Episodes | Nights over budget |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rank in order | 9.59% | 53.36% | 1,657 | 3,963 | 1,153 | 0 |
| Pack by priority | 18.96% | 48.60% | 3,611 | 3,963 | 176 | 0 |
| Match packed count, uncapped | 21.09% | 54.20% | 3,611 | 8,997 | 2,128 | 44 |
| Expand earlier requests, uncapped | 21.22% | 54.40% | 3,645 | 9,102 | 2,138 | 44 |

Combine both nights for each person before calculating coverage (disagreements at focal selections divided by all retained disagreements) and yield (disagreements at focal selections divided by focal selections). Average those fractions equally over people. All 22 contributed to every mean. Every recording had some support and some disagreements. The primary interval resamples 22 people with replacement 10,000 times at seed 822, carrying both nights and all policies together. Linear percentiles of the paired means were checked against participant multiplicity calculations. The lower endpoint exceeded zero under the frozen criterion. This interval conditions on these people, recordings, original exclusions, ratings and fitted models.

## Counts and missing context

The combined EEG and horizontal EOG classifier disagreed with the historical rating on 9,650 of 39,835 retained epochs. Of those retained epochs, 37,257 had both neighbors. The 2,578 unsupported epochs included 713 disagreements. Every coverage denominator includes those disagreements. Counts below pool epochs, giving larger denominators more weight.

| Rule | Found | Missed with both neighbors | Missed without support | Pooled coverage | Pooled yield |
| --- | ---: | ---: | ---: | ---: | ---: |
| Rank in order | 883 | 8,054 | 713 | 9.15% | 53.29% |
| Pack by priority | 1,764 | 7,173 | 713 | 18.28% | 48.85% |
| Match packed count | 1,958 | 6,979 | 713 | 20.29% | 54.22% |
| Expand earlier requests | 1,986 | 6,951 | 713 | 20.58% | 54.49% |

The uncapped comparisons explain a cost of grouping. Taking the top 3,611 supported requests by rank, matched to the packed count **within each night**, captured 194 more disagreements than packing. It required 5,034 extra displayed epochs and exceeded the budget every night. Mean person coverage rose 11.50 points from ranking under the cap to matching the packed count without the cap. It fell 2.13 points from that comparator to packing. Together those two differences recover the primary +9.37 points. They are descriptive comparisons.

The earlier small-margin queue requested 3,963 focal epochs without charging for surrounding context. Of these, 318 lacked full context, including 171 of the original 2,157 disagreements. Expanding only the 3,645 supported requests left 1,986 disagreements at focal positions. No replacement was made. Displaying those requests required 5,139 extra epochs across 44 over-budget nights.

## Replay and checks

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, [DOI 10.13026/C2X676](https://doi.org/10.13026/C2X676), ODC Attribution 1.0. Use the authorized [local caches](SLEEP-TELEMETRY-PLAN.md) only. The original four models used 408,916 retained Cassette epochs from 153 recordings and 78 people. Distinct file digests cannot prove person-level separation across studies.

The [offline runner](../scripts/sleep_context_budget.py) checked the release index, training feature commitment, target hashes, source pins, prior confusion matrices, joint correctness and ordered transitions. It reconstructed the full prior budget aggregate, including the two rankings, overlap, uniform expectations and paired intervals. Its SHA-256 was `de1651c39febfd74f22adb4ee8b4415219f73ecae68db9f415baf9efe96fd6e1`. The reader retained 39,835 of 45,446 complete target epochs after excluding 2,672 unknown, 83 movement and 2,856 amplitude failures. Another 430 trailing seconds formed no complete epoch.

The original reader used reference annotations for eligibility. Within that fixed mask, selection received only original grid positions, recording length and the five combined-model scores. Each night's queues were frozen before disagreements were counted. Smaller gaps between the highest two scores ranked first, with earlier positions breaking ties. Rank order skipped requests that did not fit and continued through any free additions. Packing maximized the sum of descending integer rank weights. Ties favored more foci, then shorter display, then the earliest chronological tuple. Both solvers agreed on selected sets, display positions and integer objectives. A second recurrence checked the optimum. Exhaustive subset enumeration checked 8,192 generated mask, ordering and budget combinations.

Use Linux CPython 3.12, NumPy 2.3.5 and SciPy 1.17.0. The runner sets numerical thread counts to one. Set the environment variables below to approved private paths outside Git. Use fresh output names, check both exit codes and require byte equality before interpreting any result.

```sh
set -euC
umask 077
export MALLOC_ARENA_MAX=1
python -I -B scripts/sleep_context_budget.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/first.json"
python -I -B scripts/sleep_context_budget.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/second.json"
cmp "$PRIVATE/first.json" "$PRIVATE/second.json"
cmp "$PRIVATE/first.json" docs/SLEEP-CONTEXT-BUDGET-RESULTS.json
```

The first attempt was interrupted during reported host memory pressure. It ended with signal 9 after 11.99 seconds, producing zero bytes. The process log recorded 4.58 CPU seconds and 85,708 KiB peak RSS. Signal 9 alone does not identify its cause. This attempt produced no candidate. Two subsequent fresh serial processes returned code zero with the same unmodified method and identical output.

| Successful process | Elapsed seconds | CPU seconds | Peak RSS in KiB |
| --- | ---: | ---: | ---: |
| 1 | 65.14 | 58.78 | 214,872 |
| 2 | 146.07 | 75.56 | 249,588 |

Both stayed below the 260 MiB ceiling (266,240 KiB). The [original aggregate receipt](SLEEP-CONTEXT-BUDGET-RESULTS.json) contains 4,111 bytes including its final line feed. SHA-256 is `46b84f64b3c403e8c46eab61c4a268af85acbf06adacd7f7ecab5be692e38442`. Runner SHA-256 is `7a5046f8eb544c4714ef2fd0656cf3c229ce1393e438699f92df6c40d6116c29`.

The [tests](../tests/test_sleep_context_budget.py) check the receipt against prior sources and use generated controls for the algorithms. The optional private gate `test_sleep_context_budget.ContextTests.test_private_replay` uses `CEREBRO_SLEEP_CACHE`, an approved directory with private `cassette` and `telemetry` children. It checks one replay against the published bytes. The original release required two processes. Browser checks cover aggregate consistency only. A new execution cannot establish independent replication on new recordings.
