# Reviewing a tenth of a sleep recording

Reviewing epochs where the model's two highest scores were close would have exposed **23.27% of disagreements per person**, compared with **9.95% expected under uniform sampling**. The difference was **13.32 percentage points** with a paired participant bootstrap interval of **11.59 to 14.98**. All 22 participants had higher coverage with this rule than with the uniform expectation.

The [protocol was frozen before ranking](https://github.com/alovladi007/CERBRO-OS/blob/31ecb71b82ce1992735dfc10e6414b3a18fd0190/docs/SLEEP-REVIEW-BUDGET-PLAN.md). The outcome is disagreement between a fixed EEG plus horizontal EOG classifier and historical technician ratings. Reviewers did not inspect the selections in this study. The analysis cannot establish how often a reviewer would change a decision or how much time a review would take.

## How the review queue was chosen

For each night, take the number of eligible epochs, divide by ten and round down. Each rule selected 3,963 of 39,835 retained 30-second epochs across the 44 recordings, or 9.9485%. The budget was fixed within each night. There was no borrowing across nights.

The small-margin rule selected the smallest gaps between the two highest linear class scores. The other rule first selected epochs where the EEG-only prediction differed from the combined prediction. Within each of those two groups it used the same margin ordering. Earlier epochs broke exact ties. Neither rule consulted the historical stage when ranking eligible epochs. Eligibility itself depended on the annotation and signal quality checks. The uniform comparator uses the exact expected number found under sampling without replacement within each recording.

## People and epochs give different summaries

For each person, combine both nights, calculate the fraction of their disagreements captured and the fraction of selected epochs with a disagreement, then average each fraction over 22 people. The intervals below condition on the fitted models and these nights. The 10,000 paired draws resample whole participants at seed 821. Independent counts of how often each participant occurred in each draw reproduced all bootstrap means.

| Selection rule | Mean coverage of disagreements | Mean disagreement among selections | Coverage change versus uniform | 95% interval in points |
| --- | ---: | ---: | ---: | ---: |
| Uniform expectation | 9.95% | 24.23% | Reference | — |
| Small margin | 23.27% | 54.45% | +13.32 points | +11.59 to +14.98 |
| Model disagreement first | 24.08% | 55.92% | +14.13 points | +11.80 to +16.49 |

The secondary rule covered 0.81 percentage points more than the primary rule on average. Fifteen people gained, five lost and two tied. The interval from −0.31 to +1.92 points includes zero. The study provides no clear choice between the two rankings.

The next table pools epochs across participants. Larger recordings and people with more disagreements contribute more weight to the corresponding totals. Of 9,650 disagreements, the primary rule left 7,493 outside the review queue. Even with the selected enrichment, a short queue would leave most disagreements unseen.

| Selection rule | Epochs selected | Disagreements found | Disagreements missed |
| --- | ---: | ---: | ---: |
| Uniform expectation | 3,963 | 960.15 | 8,689.85 |
| Small margin | 3,963 | 2,157 | 7,493 |
| Model disagreement first | 3,963 | 2,207 | 7,443 |

The two rankings selected 2,192 of the same epochs, including 1,284 of the same disagreements. The uniform row contains expectations. No random sample was drawn to obtain these numbers.

## Where the selections fell

A change requires a different technician rating from the preceding eligible epoch on the original 30-second grid. A gap or the start of a recording breaks the comparison. This classification was applied after ranking.

| Position | Eligible | All disagreements | Small margin selected | Found | Disagreement first selected | Found |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Change | 4,364 | 1,877 | 706 | 399 | 692 | 421 |
| Stable | 34,041 | 7,350 | 3,051 | 1,651 | 3,042 | 1,647 |
| No usable predecessor | 1,430 | 423 | 206 | 107 | 229 | 139 |

| Current rating | Eligible | All disagreements | Small margin selected | Found | Disagreement first selected | Found |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wake | 3,173 | 1,337 | 427 | 253 | 425 | 384 |
| Stage 1 | 3,387 | 2,255 | 739 | 461 | 860 | 559 |
| Stage 2 | 19,597 | 3,809 | 1,800 | 928 | 1,592 | 898 |
| Deep stages 3 and 4 | 6,376 | 778 | 366 | 180 | 267 | 106 |
| REM | 7,302 | 1,471 | 631 | 335 | 819 | 260 |

The second rule found 131 more disagreements during wake but 75 fewer during REM. Both tables partition the same epochs. Adding them together would double-count observations. These comparisons are descriptive. There was no stage-specific optimization.

## Reproduce the aggregate

Use B. Kemp (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, [DOI 10.13026/C2X676](https://doi.org/10.13026/C2X676), ODC Attribution 1.0. Follow the [Sleep Telemetry preparation](SLEEP-TELEMETRY-PLAN.md) for the two authorized, private caches. The [offline script](../scripts/sleep_review_budget.py) uses 408,916 retained training epochs across 153 Cassette nights from 78 participants. It evaluates the original combined model and control on the same 44 Telemetry nights as the [prior study](SLEEP-TRANSITIONS-RESULTS.md). There is no new cohort. Distinct recording digests cannot establish person identity across the two studies.

The release provided 45,446 complete target epochs and 430 trailing seconds. Exclusions were 2,672 unknown, 83 movement and 2,856 amplitude-rejected epochs. The analysis verifies the original hashes, training feature commitment, full-recording confusion matrices, all paired counts, ordered transitions and presence of changed and stable ratings within every night. It uses the earlier independent calibration audit. It does not repeat the MNE reading. Both linear solvers produced the same selections. A scalar ranking and an independent grid traversal confirmed the decisions and cell counts.

Run in a private working directory with Python 3.12, NumPy 2.3.5 and the existing encoder environment. Put the outputs in a new private directory outside the checkout. Use a new pair of file names for each attempt.

```sh
set -euC
umask 077
python -I -B "$REPO/scripts/sleep_review_budget.py" "$CASSETTE" "$TELEMETRY" > first.json
python -I -B "$REPO/scripts/sleep_review_budget.py" "$CASSETTE" "$TELEMETRY" > second.json
cmp first.json second.json
sha256sum first.json
```

The two successful 29 December 2026 runs produced identical output, including the final newline, with SHA-256 `de1651c39febfd74f22adb4ee8b4415219f73ecae68db9f415baf9efe96fd6e1`. The first process used 84.16 CPU seconds, 123.58 elapsed seconds and 231,596 KiB peak resident memory. The second used 93.75 CPU seconds, 158.29 elapsed seconds and 254,512 KiB. These measurements include input verification on a shared host. The [browser](../web/app/js/views/sleep-review-budget.mjs) checks the aggregate and its arithmetic. It cannot reconstruct individual rankings or rerun the participant resampling without private inputs.
