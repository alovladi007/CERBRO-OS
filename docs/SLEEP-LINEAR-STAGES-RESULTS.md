# How eye movements changed recall within each sleep stage

The [follow-up plan](SLEEP-LINEAR-STAGES-PLAN.md) at `5ec8cf4` was fixed
after seeing the [linear study](SLEEP-LINEAR-RESULTS.md) totals. The
following exploratory estimates compare EEG plus EOG with EEG on the
same epochs. They describe the linear classifiers only.

| Reference stage | People | Epochs | Pooled change | Equal-person change |
| --- | ---: | ---: | ---: | ---: |
| Wake | 78 | 279,547 | +0.47 [−0.14, +1.09] | +0.42 [−0.21, +1.04] |
| Stage 1 | 78 | 21,479 | +4.77 [+1.63, +8.03] | +3.99 [+1.09, +6.90] |
| Stage 2 | 78 | 69,110 | +6.71 [+4.80, +8.71] | +6.76 [+4.78, +8.82] |
| Stages 3 and 4 | 72 | 13,033 | −0.35 [−1.32, +0.57] | −0.45 [−1.42, +0.47] |
| REM | 78 | 25,747 | +6.40 [+2.56, +10.04] | +6.36 [+2.68, +10.01] |
| Wake in context | 78 | 65,005 | −0.23 [−1.69, +1.29] | −1.02 [−2.43, +0.51] |
| Wake outside context | 78 | 214,542 | +0.68 [+0.13, +1.31] | +0.74 [+0.16, +1.38] |

Changes are percentage points of recall. The last two rows split the
first. Stage 2 had the largest point estimate on both scales. This does
not establish a difference between stages. Intervals reuse participants,
condition on fixed fits and are unadjusted for multiple comparisons.
Participants without any retained epochs of the reference stage cannot
contribute to its recall. Six people had no retained stage 3 or 4 epochs.

Reproduce with `python scripts/sleep_linear_stages.py "$PRIVATE_SLEEP"`.
The script repeats the full linear study, checks all its published
aggregates and verifies the paired counts against each person's stage
margins before aggregation. Multiplicity weights and direct indexing
agree on 10,000 participant bootstrap draws at seed 818. The companion
test includes a generated example where pooling and equal weighting
give changes of opposite sign.

Uses information from Kemp (2013), [Sleep-EDF Expanded 1.0.0](https://doi.org/10.13026/C2X676),
PhysioNet. ODC Attribution 1.0.
