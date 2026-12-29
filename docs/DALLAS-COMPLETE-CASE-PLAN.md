# Dallas sensitivity plan for recall and MRI in the same people

## Question and timing

How much does the difference in mean absolute error (MAE) between the
age-and-both-measures forecast and persistence change when both outcomes
are scored in the same people? The [published analysis](DALLAS-FORECAST-RESULTS.md)
issued both forecasts to 108 people. It scored recall in 74, MRI in 69
and reported that 67 had both measurements. Different follow-up groups
could contribute to the differences in apparent performance.

Freeze this protocol before opening any private inputs or calculating
any new endpoints for this sensitivity. The existing aggregate results
and source correction were known when framing the question. This is a
retrospective, exploratory sensitivity in the same evaluation cohort.
It supplies neither a new holdout nor an independent site. Preserve the
original analysis, including its primary comparison. Report both
sensitivity endpoints regardless of direction.

## Fixed release and verification gates

Credit the Dallas Lifespan Brain Study participants and Park DC et al.,
[Scientific Data 12, 846 (2025)](https://doi.org/10.1038/s41597-025-04847-7).
Retain the permissions, CC0 1.0 terms, credit and privacy restrictions
in the [original plan](DALLAS-FORECAST-PLAN.md) at
`1838748aa98205268cb2b267272062dc2636ee05` and the
[source amendment](DALLAS-FORECAST-AMENDMENT.md) at
`ab97b0eda5ca8f45fa85d56f82ad9898014858f3`.

* Use the original OpenNeuro ds004856 [v1.3.0](https://doi.org/10.18112/openneuro.ds004856.v1.3.0)
  roster, dictionary and structural workbook. Repeat the failed heading
  check on its putative episodic workbook. That branch remains blocked.
  Only the amendment's [v1.2.0](https://doi.org/10.18112/openneuro.ds004856.v1.2.0)
  episodic workbook supplies delayed recall. The releases share roster
  and dictionary blobs. Keep their files separate.
* Work offline from the owner-only cache. Verify all nine objects using
  the original byte counts, pointers, release metadata and digests.
  Pin the three unchanged readers and forecast scripts to the code hashes
  in the [original aggregate](DALLAS-FORECAST-RESULTS.json), published at
  `4893b47a9a96ae1e6354cffa160512b7d7e9d3c7`. Require byte-exact
  reproduction of that report, SHA-256
  `e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5`,
  before releasing a sensitivity result. Use CPython 3.12.16, NumPy
  2.2.6 and one numerical thread.
* Record this plan's publication revision and digest, the new code
  digests and the original report digest. Stop on changes in permission,
  linkage, headings, split, counts, issue-time rules, reproduction or
  numerical checks. Report the failure without substituting data or
  selecting another analysis.

## Issue time and common support

Reuse `dallas_tables.split` on all 464 roster identifiers before filtering.
Keep every wave of a person together in the original hash order. Retain
the original 278 development and 186 evaluation assignments. Apply
`dallas_forecast.history` using both measurements in waves 1 and 2,
cognitive ages 18–110 and both early intervals within 1–10 years.
Require 154 eligible development and 108 eligible evaluation people,
disjoint by identifier. Keep all eligible development people regardless
of later return.

Use C for `HopDelayRcll15` in words (integer 0–12). H is 1,000 times
bilateral hippocampal volume divided by that person's wave-1 intracranial
volume, in parts per thousand. Preserve all original validity, linkage
and attendance rules. A valid zero recall score is observed. Distinguish
nonreturn from an attended but unavailable measurement by modality.

For this replay, issue the original forecasts for all 108 from waves 1
and 2 before projecting third-wave worksheet measurements. Use
`dallas_forecast.forecast` and the independent augmented least-squares
point check (maximum absolute discrepancy below 10⁻⁹ per endpoint).
Rule 5 predicts annual change from development wave-1 age, C and H,
using each endpoint's own early interval, development-only scaling and
ridge penalty 10 with an unpenalized intercept. Apply at wave 2 for
4.5 years, clipping continuous C forecasts to [0, 12] and H forecasts
to [0, 1,000]. Rule 1 carries the corresponding wave-2 value forward.
Do not tune, update or fit on evaluation people. Later timing, attendance
and outcomes cannot enter eligibility or forecasts.

Only then form masks in evaluation order. `O_C` and `O_H` contain usable
wave-3 observations of each endpoint. B is their intersection. Verify
the published counts 74, 69 and 67 respectively, a minimum of 25
people per scored group, and identical ordered B identifiers across
endpoints. Missingness in one modality never erases an observed value
of the other. A shared study wave does not imply same-day visits.

## Two prespecified paired comparisons

For each endpoint Y separately, let a be the rule-5 forecast, b the
rule-1 forecast and y the observed target. Within each person compute
`d = |a − y| − |b − y|`. Negative values favor rule 5. Use equal
participant weights and the endpoint's own units throughout.

1. Estimate the paired MAE difference `D(B) = mean_B(d)` and the
   corresponding difference `D(O)` on all available observations.
   The two common-group contrasts are the sensitivity endpoints.
2. Quantify the effect of changing the scoring group as
   `D(B) − D(O)`. This is a nested comparison with shared observations.
   Check the differences independently by subtracting the two arm MAEs
   within each mask. Reconcile `D(O)` and the full-group bounds below
   against the published rule-5 versus rule-1 values within 10⁻⁸
   absolute units. Require internal arithmetic agreement within 10⁻⁹.

Do not pool words and normalized volumes, compare numerical magnitudes
across units, test a composite endpoint, or claim an incremental effect
of adding a modality from the comparison with persistence.

## Refit uncertainty

Use one NumPy `Generator(PCG64(4856003))` and 5,000 draws, in order.
Per draw call `integers(154, size=154, dtype=int64)` once and then
`integers(108, size=108, dtype=int64)` once. Index the eligible arrays
in frozen split order, with replacement. Reuse both index vectors for
both endpoints, all rules and all masks. Keep repeated people with
their multiplicities and preserve each person's complete history and
availability pattern. Draw no extra random numbers when batching.

Refit the development rate models, including centers, scales and
intercepts, on the sampled development array. Predict all sampled
evaluation rows before applying their masks. Within each draw calculate
`D(B)`, `D(O)` and their difference using the sampled denominators.
Compute two-sided 95% linear percentile intervals for the common effect
and the paired shift. Never subtract separately estimated interval
endpoints. These intervals resample evaluation availability patterns
and may differ from the original outcome-specific bootstrap. They
describe sampling variation within this split and observed follow-up,
without resolving missing outcomes. Stop on an empty required mask,
nonfinite statistic or failed fit. Never redraw selectively.

## Missing-outcome tipping calculation

Keep the original point forecasts fixed. For each Y use **all** of its
observed scores, including observations outside B. Let `S = sum_O(d)`,
`m = 108 − |O|` and `W = sum_missing |a − b|`. Require 34 missing C
and 39 missing H. Using 41 missing targets for both would discard known
outcomes. Do not impute scores.

The unknown average paired loss difference t among those missing Y
would give `(S + m × t) / 108` overall. Report the break-even average
`t* = −S / m` and the allowable envelope `[−W/m, W/m]`. Verify that
its endpoints reproduce `[(S−W)/108, (S+W)/108]`. Report whether a
strict reversal lies inside this envelope, only a boundary tie is
possible, or the observed direction survives throughout. Compare
`|S|` with `W` at tolerance 10⁻⁹ in summed units. If `|S|` is within
that tolerance of zero, label the observed contrast tied. Handle
`W = 0` as a fixed contribution of zero.

At the boundary, the envelope touches zero without crossing it.
This is a deterministic stress test of the observed-outcome comparison.
The envelope follows from the triangle inequality. A threshold within
it does not establish a plausible dropout mechanism or that an exact
tie is attainable with integer recall or positive constrained volumes.
Keep this envelope distinct from refit uncertainty.

## Release and interpretation

Use a separate aggregate report and executable checks. Before release
test generated overlapping masks, missing only one outcome, true zero
recall, resampling multiplicities, identical forecasts, boundary ties,
sign reversals and the absence of wave-3 influence on fitted forecasts.
Verify the first ten refits against the independent point solver and
reproduce the complete report in two fresh processes.

The single-modality residual groups are small. Publish no residual-group
statistics, individual records, predictions, IDs, raw index vectors,
coefficients, per-rule error totals or exact new common-group estimates.
Use one disclosure grid per endpoint, 0.05 words for C and 0.01 parts
per thousand for H. Release the common effect only as the interval
between the grid point at or below it and the next grid point.
Derive the paired shift's display range by subtracting the published
available-outcome estimate from that same interval and rounding outward.
Round all new bootstrap interval limits outward on the same grid.
Retain no higher precision for these estimates in JSON, plots or logs.
This reduces the precision of differencing against prior tables.
Use the published denominators. Report the tipping threshold and envelope
to four decimal places since they use only the previously reported
full-group contrast and bounds.

People with complete follow-up may differ from those who did not return.
Using a common group cannot correct that selection. Retain the original
limitations on scanner changes at wave 3, repeated testing, unequal
intervals, single-site design and unknown timing of curated inputs.
No multiplicity-adjusted inference, disease prediction, evidence of
equivalence, treatment recommendation or clinical validation is intended.
