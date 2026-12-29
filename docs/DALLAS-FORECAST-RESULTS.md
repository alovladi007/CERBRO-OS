# A hippocampal measure did not improve the observed word-recall forecast

Adding MRI to age and the last delayed-recall score changed mean absolute
error by **+0.00205 words** among 74 people with a third-wave score.
The 95% participant bootstrap interval ran from **−0.05436 to +0.10352**
words. Negative values favor adding MRI. The small positive point
estimate offers no evidence of improvement. The interval also leaves room
for benefit. This analysis cannot establish equivalence.

The forecast used the same 108 eligible evaluation participants for
both outcomes. Thirty-four lacked a later recall score. With the fitted
forecasts fixed, allowing every missing score to take any permitted value
gives a full-group difference from **−0.00134 to +0.00415 words**.
Those bounds answer a different question from resampling participants
and refitting the models. The two predictions often agree closely, which
limits how much unknown scores can change the paired difference.

## A failed source check and a frozen amendment

The [original plan](DALLAS-FORECAST-PLAN.md) was published at
`1838748aa98205268cb2b267272062dc2636ee05`. The original linked
analysis remains **blocked**. All six objects in OpenNeuro ds004856
v1.3.0 matched their expected lengths and digests. The file named
`Construct4_EpisodicMemory.xlsx` duplicates the object listed for
working memory. None of the three worksheets has `HopDelayRcll15`.
We preserved the file and included the failed heading check in the
[aggregate](DALLAS-FORECAST-RESULTS.json).

After inspecting headings and before measuring outcomes, we published
one [source amendment](DALLAS-FORECAST-AMENDMENT.md) at
`ab97b0eda5ca8f45fa85d56f82ad9898014858f3`. The previous release
v1.2.0 uses identical Git blobs for the participant roster and dictionary.
Its distinct episodic workbook matched the declared size, SHA-256, annex
pointer and release. Each explicitly numbered Episodic Memory worksheet
had the exact subject, wave, attendance and delayed-recall headings.
All other inputs and analysis rules stayed fixed. The results below
use this amended source. These snapshots contain the same people.

## Who contributed observations?

All 464 roster keys linked uniquely to each selected worksheet at its
declared wave. No workbook-only rows, duplicate keys, missing baseline
intracranial volumes, within-table flag conflicts, uncertain attendance
or invalid measurements were found. The two modality columns below each
divide their denominator into usable measurements, returned but
unavailable measurements, and explicit nonreturns, in that order.

| Group | People | Recall, usable / unavailable / nonreturn | MRI, usable / unavailable / nonreturn | Both usable |
| --- | ---: | ---: | ---: | ---: |
| Wave 1 | 464 | 426 / 38 / 0 | 464 / 0 / 0 | 426 |
| Wave 2 | 464 | 322 / 15 / 127 | 295 / 42 / 127 | 289 |
| Wave 3 | 464 | 213 / 2 / 249 | 190 / 34 / 240 | 183 |
| Eligible development, wave 3 | 154 | 99 / 0 / 55 | 90 / 11 / 53 | 89 |
| Eligible evaluation, wave 3 | 108 | 74 / 0 / 34 | 69 / 7 / 32 | 67 |

Attendance uses the flag and cells for each modality separately.
At wave 3 nine people had a cognitive nonreturn and a recorded MRI
return, including two eligible evaluation participants. Their MRI records
were assessed on their own terms. A recorded visit need not include both
measurements. Ten participants had usable recall at waves 1 and 3 but
no usable wave 2 score. Fourteen had this pattern for MRI. Seven had
usable recall after an explicit wave 2 nonreturn, and six had usable
MRI after an explicit wave 2 nonreturn. A missed wave need not imply
permanent dropout.

The participant hash split preceded eligibility. Of 278 development
participants, 124 lacked complete early measurements and **154** were
eligible. Of 186 evaluation participants, 78 lacked complete early
measurements and **108** were eligible. Nobody with all four early
measurements was lost to age or interval checks. Development retained
people with missing third-wave observations.

## Forward transfer between waves

The model learned annual change between waves 1 and 2 in development.
At completion of wave 2, we forecast the next measurement in the
evaluation group at a nominal horizon of 4.5 years. The analysis issued
all five predictions per outcome before scoring wave 3. Neither timing
nor attendance at wave 3 entered estimation, allocation or eligibility.
The reported cognitive and MRI intervals differ. People with an observed
outcome had a median elapsed time of 5.305 years for recall (74 of 74)
and 5.08 years for MRI (69 of 69). The study waves can span different
days. The calendar ordering across participants is unknown.

The personal slope uses the person's own earlier change per year. The
group slope uses the development mean. The two fitted rules use age and
either the same measure alone or both measures, with fixed ridge penalty
10 and development-only scaling. We clipped continuous predictions to
the specified outcome limits. An independent augmented least-squares
calculation agreed within 4 × 10⁻¹⁵ outcome units for all point forecasts.

Each row reports mean absolute error (MAE), mean signed error as forecast
minus observation, and paired MAE difference relative to carrying forward
the wave 2 measurement. Intervals are two-sided 95% linear percentiles of
5,000 paired participant bootstrap replicates per outcome. Each replicate
sampled the eligible development group, then the observed evaluation
group separately and refit both regressions and the group slope. The
final column gives worst-case differences over all 108 issued forecasts
with no assumptions about dropout. The aggregate records up to ten
significant digits per estimate.

### Delayed recall in words, 74 observed

| Forecast | MAE [95% interval] | Signed error | Difference vs persistence [95% interval] | Full-group bounds |
| --- | ---: | ---: | ---: | ---: |
| Persistence | 1.78378 [1.45946, 2.10811] | +1.00000 | Reference | Reference |
| Personal slope | 2.99889 [2.47088, 3.52687] | +1.01497 | +1.21511 [0.84415, 1.58185] | [0.25864, 1.40651] |
| Group slope | 1.70167 [1.37805, 2.03797] | +0.68450 | −0.08212 [−0.25645, 0.08038] | [−0.15102, 0.03850] |
| Age and recall | 1.65141 [1.36618, 2.03076] | +0.51122 | −0.13238 [−0.49962, 0.31518] | [−0.51132, 0.32991] |
| Age, recall and MRI | 1.65346 [1.36724, 2.04028] | +0.51551 | −0.13033 [−0.49266, 0.32915] | [−0.50954, 0.33094] |

The two-measure model's observed error was lower than persistence but
the interval crossed zero. Extrapolating each person's previous slope
raised error even at the most favorable missing-score bound. At wave 2
the average score was 5.581 words in people with an observed target and
4.441 words in those missing the target. Those groups can differ before
follow-up. The reasons are unknown.

### Normalized hippocampal volume, 69 observed

The unit is one part per thousand of baseline intracranial volume.
The numerator is the sum of left and right hippocampal volumes at
each wave. Every wave uses the same person-specific baseline denominator.

| Forecast | MAE [95% interval] | Signed error | Difference vs persistence [95% interval] | Full-group bounds |
| --- | ---: | ---: | ---: | ---: |
| Persistence | 0.33105 [0.26987, 0.39513] | +0.23720 | Reference | Reference |
| Personal slope | 0.46264 [0.36347, 0.57311] | +0.06261 | +0.13159 [0.03716, 0.23124] | [−0.09167, 0.25981] |
| Group slope | 0.27510 [0.22684, 0.33220] | +0.00099 | −0.05595 [−0.10493, 0.00101] | [−0.12104, 0.04955] |
| Age and MRI | 0.25495 [0.21327, 0.31473] | +0.00536 | −0.07610 [−0.12724, −0.01085] | [−0.15839, 0.06115] |
| Age, MRI and recall | 0.25641 [0.21441, 0.31479] | +0.01642 | −0.07464 [−0.12420, −0.01313] | [−0.16267, 0.06729] |

The descriptive comparison of both measures against age and MRI alone
was **+0.00146** [−0.01690, +0.02200]. The full-group bounds were
[−0.01524, +0.01710]. Both fitted rules had lower observed error than
persistence, but missing outcomes could reverse that difference. At
wave 2 the mean normalized volume was 5.034 for observed follow-up
and 4.883 for missing follow-up. No outcome was imputed.

## Scope, source credit and limits

These are retrospective research estimates from one Dallas cohort at
one site. The study reports a newer 3 T scanner at wave 3, cross-sectional
FreeSurfer 5.3 processing and manual quality review. We cannot verify
when the curated measurements became available or whether reviewers knew
later visits. Scanner differences, repeating the task, selective return,
interval variation and the initial complete-history requirement all limit
generalization. Bounds cover the eligible evaluation group only. There
is no independent site, multiplicity correction, disease endpoint or
prospective clinical validation. This analysis cannot identify the cause
of a change, diagnose neurodegeneration or guide individual care.

Credit the participants and Park DC et al., Dallas Lifespan Brain Study,
[Scientific Data 12, 846 (2025)](https://doi.org/10.1038/s41597-025-04847-7).
The authors acknowledge the National Institute on Aging (5R37AG-006265-27
and RC1AG036199), oversight by UT Southwestern and separate consent
for open access and future analysis. [OpenNeuro ds004856 v1.3.0](https://doi.org/10.18112/openneuro.ds004856.v1.3.0)
and [v1.2.0](https://doi.org/10.18112/openneuro.ds004856.v1.2.0)
are public under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
Respect [OpenNeuro terms](https://docs.openneuro.org/policy/general.html)
and participant privacy. We publish only aggregate results and provenance.

## Reproduce locally

The reference run used CPython 3.12.16 and NumPy 2.2.6 with one
numerical thread. A complete private cache is about 4 MB. The source
reader requires a direct owner-only directory outside the checkout,
never overwrites an object and verifies both releases before analysis.
The first command uses public network access. Skip it for a verified
cache. The analysis and tests use no network.

```sh
python -B scripts/dallas_source.py ../imaging_dallas --amendment
python -B scripts/dallas_forecast.py ../imaging_dallas --verify
CEREBRO_DALLAS_CACHE=../imaging_dallas python -B -m unittest discover -s tests -p test_dallas_forecast.py
```

Without the environment variable the suite skips the private replay.
Without `--verify` the analysis prints aggregate JSON. Exact comparison
includes software and code hashes. Differences in linear algebra libraries
can affect last-place rounding. Inspect any mismatch independently.
Never commit a cache or participant rows.
