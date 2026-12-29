# Paired follow-up forecasts

Open **Research laboratories → Paired follow-up forecasts** at
`#research-labs/paired-followup`. This optional local analysis asks
whether adding a second measurement reduces absolute forecast error.
It keeps the existing longitudinal review and the
[Dallas analysis](DALLAS-FORECAST-PLAN.md) separate.

The tool adapts the [Dallas forecasting code](../scripts/dallas_forecast.py).
It uses a common visit clock, user-assigned partitions, protocol-defined
ranges, no age covariate and 2,000 bootstrap draws. The published Dallas
study has its own split, variables, timing, eligibility criteria,
[amendment](DALLAS-FORECAST-AMENDMENT.md) and random generator. This
workflow cannot reproduce its results directly. It contains no study
records or evidence of clinical performance.

## Before loading a file

1. Use an authorized, pseudonymized roster. Choose independent people,
   avoid overlap between partitions and keep every visit of a person
   together. Assign partitions before inspecting follow-up or errors.
   The tool cannot detect aliases, families, repeated exposures or shared
   acquisition sources. Correlated people can invalidate the intervals.
2. Choose the scheduled target day D from 30 to 3,650 whole days after
   your protocol origin. The default is 180. Both measures must use the
   same visit clock. Set inclusive lower and upper limits for each
   measurement from the protocol before inspecting observations. The
   limits are required, between −1 billion and 1 billion and at least
   0.000001 apart. Keep consistent units within each measure.
3. Choose the paired CSV and select **Compare forecasts**. Switch outcome
   and contrast to inspect errors. **Cancel or clear** stops computation
   and removes the displayed report. Changing a setting invalidates the
   previous export. Select the file again to rerun.
4. Inspect both denominators and the small-group warning before using
   **Export aggregate JSON**. Keep the original roster, units and protocol
   in your approved private storage for any independent replay.

## Input and eligibility

Use the paired format accepted by longitudinal review. The header is
available in the CSV guide.

```csv
person,partition,visit,day,imaging,cognition
```

Use plain UTF-8 without quotes, spaces around separators or blank rows.
Limits are 2 MiB, 2,500 people, 7,500 visits and 256 characters per row.
Each participant code starts with a letter or digit and has 1–48 ASCII
letters, digits, underscores or hyphens. Case variants, repeated visits,
reversed visits and cross-partition codes stop the comparison. Use
`development` or `evaluation`. Include at least five distinct people
per partition for a coverage report.

| Visit | Role | Earliest day included | First day excluded | For D = 180 |
| --- | --- | ---: | ---: | --- |
| 0 | Baseline | 0 | D / 6 | [0, 30) |
| 1 | Interim and forecast issue | D / 3 | 2D / 3 | [60, 120) |
| 2 | Second follow-up | 5D / 6 | 7D / 6 | [150, 210) |

Supply elapsed days and finite values in plain decimal or scientific
notation, at most 32 characters. Nonzero magnitudes must be at least
10⁻¹². An observed zero is valid within its declared range. Leave an
unavailable measurement empty and omit an absent visit. Invalid values,
dates outside their windows and out-of-range measurements stop the
whole import. A blank value on a recorded visit stays distinct from an
absent visit. A completely omitted person cannot enter any denominator.

The eligibility flow excludes incomplete baseline pairs first, then
incomplete interim pairs. Both measures must be available at both early
visits. A missing final row or outcome never excludes an otherwise
eligible person from the forecast population. At least 40 eligible
development people are required for fitting. All five rules are issued
for every eligible evaluation person before scoring either endpoint.
Each measure needs 25 observed evaluation outcomes to release estimates.
The other measure may still qualify. Coverage remains available when
scoring is withheld.

## Forecast rules

For each target Y, calculate the early daily rate
`(Y1 − Y0) / (day1 − day0)`. Every rule starts at Y1. The remaining
time is `D − day1`. The actual final visit day is used only to check
the scheduled window.

| Rule | Rate applied for the remaining time |
| --- | --- |
| Last value | Zero |
| Personal slope | The evaluation person's early daily rate |
| Group slope | Mean early daily rate of the eligible development group |
| One measure | Development ridge fit of early rate on Y0, applied to Y1 |
| Two measures | Same fit adding the other baseline measure, applied to both interim values |

For each ridge fit center and scale the development baseline predictors
using population standard deviations. A constant predictor uses scale 1.
Use the same transformation at evaluation. Minimize the sum of squared
residuals plus ten times the squared slope-coefficient norm. Leave the
intercept unpenalized. The implementation solves the centered one- or
two-predictor system directly. Clip continuous forecasts to the declared
range. No feature selection, hyperparameter search, date adjustment,
outcome imputation or age adjustment occurs.

## Read the two ranges separately

The observed comparison reports mean absolute error in the supplied
units, signed error as forecast minus outcome, and the mean paired
absolute error difference. Negative differences favor the first rule.
Each alternative is compared with persistence, plus the two-measure
versus one-measure comparison. Every contrast uses the same observed
people for both rules. There is no adjustment for multiple comparisons.

**Sampling interval.** Within each measure independently, sort people
by lowercased ASCII code. Draw eligible development people with
replacement at the original sample size and refit the models. Draw the
observed evaluation participants with replacement at their observed
sample size. Preserve each person's visits and every rule together.
Repeat 2,000 times. The 2.5th and 97.5th percentiles use type 7 linear
interpolation. The deterministic Mulberry32 generator uses rejection
sampling for indices and seeds 2145391 for imaging and 2145392 for
cognition. These intervals condition on observed outcomes. They cannot
resolve selective return or validate calendar ordering across people.

**Missing outcome bounds.** Let N include all eligible evaluation
people. For clipped forecasts a and b in [L, U], the paired difference
`|a − y| − |b − y|` ranges from `−|a − b|` to `+|a − b|` as the unknown
target y varies within that interval. For each contrast, sum the observed
differences. Subtract and add the sum of the missing people's forecast
distances. Divide both endpoints by N. For one rule, each missing loss
can range from zero to `max(a − L, U − a)`. Use each missing person's
own limits for groups with ten or more missing outcomes. These bounds
allow continuous target values. Discrete target restrictions can make
them conservative.

For one to nine missing outcomes, use the entire declared width U − L
per missing outcome in place of any distance based on private forecasts.
This protects small cells from revealing individual distances. With
complete observations the bounds coincide with the observed estimate.
Bounds keep models fixed. They omit sampling variation and cannot cover
people who lack early history.

## Privacy and verification

The [worker](../web/lib/paired-followup-worker.mjs) reads the selected
file locally. It sends only a progress count, fixed error text or the
[aggregate report](../web/lib/paired-followup.mjs) to the view. There
is no upload, project log or browser storage operation in this workflow.
The report omits codes, paths, files, hashes, raw rows, coefficients
and personal forecasts. Counts, ranges and differences between repeated
exports can still expose sensitive information. Use a trusted device and
review any sharing under the applicable data agreement.

The [Node tests](../tests/paired-followup.test.mjs) use generated
measurements. They check an independently calculable ridge solution,
shared-person resampling, development refits, missing-outcome extremes,
small-cell protection, chronological validation, leakage controls and
worker output. The [browser fixture](../tests/paired-followup-browser.py)
uses generated visits and a temporary loopback server.

```sh
node --test --test-concurrency=1 tests/paired-followup.test.mjs
python3 -B tests/paired-followup-browser.py
```
