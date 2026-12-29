# How often did three observers mark the same interval?

In the 57 recordings with at least one positive mark, **39.83%** of positive intervals on average belonged to a matched trio under the primary overlap rule. The 95% recording bootstrap interval was **29.83% to 50.02%**. The 22 recordings with no positive interval have no denominator for this question. All 79 recordings remain in the coverage report.

These are agreements among annotations. The analysis has no independent reference standard or waveform input. It cannot estimate detection accuracy or determine how many biological events occurred.

## Why count intervals?

In the [earlier analysis](NEONATAL-AGREEMENT-RESULTS.md), one long positive mark could explain disagreement at several nearby seconds. Here we converted each observer's uninterrupted positive seconds to a single interval. If two observers split a long mark in two, the third observer's long interval can enter only one trio. This gives short marks and long marks one vote each.

Each trio uses one interval per observer. The three must share a common time. The primary rule requires that shared time to occupy at least one third of their union. Assignments maximize the number of distinct ordered trios, then the common time. An exact tie favors the earlier shared start. The [frozen protocol](NEONATAL-INTERVAL-PLAN.md) specifies two additional overlap thresholds and a generated tie example.

| Required shared time | Candidate trios | Selected trios | Matched intervals | Unmatched intervals | Equal-recording mean (95% interval) | Pooled match fraction |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Any positive intersection | 343 | 234 | 702 | 677 | 44.78% (35.12–54.64%) | 50.91% |
| At least one third | 185 | 182 | 546 | 833 | 39.83% (29.83–50.02%) | 39.59% |
| At least one half | 156 | 156 | 468 | 911 | 35.29% (25.74–44.99%) | 33.94% |

The equal-recording mean gives one vote to each of the 57 recordings, including recordings with marks but no possible trio. The pooled denominator is **1,379 positive intervals**. It gives greater weight to recordings with more intervals. Under the primary rule, 182 trios account for 546 matched intervals. Those trios covered 27,722 of the 39,259 unanimously positive seconds, or 70.61%. The duration tie-breaker favors greater coverage, so this percentage is descriptive.

We found 122 intervals overlapping two or more distinct positive runs of at least one other observer. This can reflect different boundary or splitting choices. It cannot identify the observer responsible for an error. The breakdown of the 833 unmatched intervals is withheld because a component did not meet the minimum recording support for release.

## What changes when one observer's timing is reversed?

We reversed each observer's track separately in each recording and left the other two in their original order. This preserves each run's length and each recording's interval count. Applying the one-third rule and averaging the three reversals within each recording gave **3.85%** (95% interval 1.68–6.57%). The original minus reversed paired difference was **35.98 percentage points** (26.39–45.78).

Reversal preserves the timing relationship of two observers and reverses temporal trends in the third. It can leave symmetric patterns unchanged. This comparison tests the sensitivity of this particular assignment to timing. It supplies no chance correction or probability of a false positive.

## Verification

The study reuses exactly 402,825 seconds, three observers and 1,208,475 ratings. The corrected CSV files and MATLAB cells agreed under one consistent observer ordering. All three prior paired tables, the 163,713 positive ratings and 2,445,117 padding cells reconciled. All complete seconds were retained. A sweep and an independent common-time-grid calculation agreed. Maximum assignment counts were checked independently, including after reversing time. Generated exhaustive examples checked ties, gaps and fragmented marks.

The intervals come from 10,000 paired recording resamples with seed 79037. They describe variation among the observed recordings with this team of readers. They cannot establish independence of the underlying people, transfer to another scoring team or performance at another site. No additional participants entered the study.

The [plan](https://github.com/alovladi007/CERBRO-OS/commit/99a6221819458bdf0043dd00e12a71db26c49205) and [code](https://github.com/alovladi007/CERBRO-OS/commit/bb113dbde568f5646f4c2f0947481b38e05fc924) preceded the interval calculation. The initial directory failed the input-location check because a parent had a Git marker. That attempt read no annotations and produced no report. Four verified files were staged in a private directory outside the marked workspace. The code, files, thresholds and selection rules stayed unchanged.

Two fresh offline workers returned identical serialized aggregates. The coordinator recorded two successful processes in the [release JSON](NEONATAL-INTERVAL-RESULTS.json), SHA-256 `24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7`. The pair took 6.31 seconds on the shared CPU host with CPython 3.12.16, NumPy 2.3.5 and SciPy 1.17.0. The JSON records the full environment and source digests. An authorized user can reproduce the check from an absolute, owner-only directory outside version control using the pinned transfer environment.

```sh
OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1 \
  python -I -B scripts/neonatal_intervals.py "$CEREBRO_NEONATAL_CACHE"
```

## Credit

Nathan Stevenson, Karoliina Tapani, Leena Lauronen and Sampsa Vanhatalo, *A dataset of neonatal EEG recordings with seizures annotations*. [Zenodo version 4](https://doi.org/10.5281/zenodo.4940267), [Scientific Data descriptor](https://doi.org/10.1038/sdata.2019.39), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The interval transformation, non-reusing assignment, reversal comparison and aggregate reporting are additions to the original annotations.
