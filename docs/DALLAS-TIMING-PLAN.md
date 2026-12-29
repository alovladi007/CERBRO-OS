# Dallas timing sensitivity after forecast issue

## Question and limits

How much does using a person's own realized follow-up interval change
apparent error beyond using the same distribution of intervals from
other people? The [original forecasts](DALLAS-FORECAST-RESULTS.md) used
4.5 years. The observed medians were 5.305 years for recall and 5.08
for MRI. The original contrasts and [common-group results](DALLAS-COMPLETE-CASE-RESULTS.md)
are known. This is an exploratory reuse of one evaluation group. Freeze
the plan before inspecting any new timing contrasts.

The original issue-time rule stays fixed. This separate sensitivity
uses realized intervals **only after issue**, in two deliberately
retrospective calculations. Neither is a usable wave-two forecast. The
roster gives elapsed years, not verified calendar dates or future
scheduling information. A timing association may reflect selection,
baseline differences, task repetition, a newer scanner at wave three or
unknown curation timing. No causal, external validation, multiplicity,
equivalence or clinical claim is planned.

## Frozen evidence and issue order

Use the same nine approved private objects offline. Preserve the
[original protocol](DALLAS-FORECAST-PLAN.md), [source correction](DALLAS-FORECAST-AMENDMENT.md)
and [common-case gates](DALLAS-COMPLETE-CASE-PLAN.md). Credit Dallas
Lifespan Brain Study participants and [Park DC et al.](https://doi.org/10.1038/s41597-025-04847-7).
OpenNeuro ds004856 [v1.3.0](https://doi.org/10.18112/openneuro.ds004856.v1.3.0)
supplies roster, dictionary and structural MRI. Its mislabeled episodic
workbook stays blocked. Only [v1.2.0](https://doi.org/10.18112/openneuro.ds004856.v1.2.0)
supplies recall. Retain CC0 1.0 terms, source credit, privacy and
aggregate-only restrictions. No new acquisition or linkage.

Require exact input and method digests and byte-exact replays of both
aggregates before any new analysis. Their SHA-256 values are
`e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5`
and `f7f38ee747f43f19625bdaf347e848f2eaf8bd46c7c4d276db4afb6dc9efc016`.
Use a fresh pass in the original hash order, 464 roster members, 278/186
assigned and 154/108 eligible development/evaluation participants.
Only waves one and two, cognitive ages at those waves and their two
early intervals may reach eligibility and estimation.

For each endpoint freeze rule 5's annual rate for all 108 evaluation
participants before projecting wave-three outcomes or using later
intervals. Refit the original development-only ridge model of early
annual change on age, same measure and other measure, penalty 10 and
unpenalized intercept. Preserve scaling, baseline intracranial
denominator and all endpoint rules. Use raw rates before clipping.
Do not infer rates by undoing a clipped forecast. Verify nominal
forecasts for every eligible person against the original function.

Then apply the original endpoint-specific masks. Require exactly 74
usable delayed recall scores (C, words), 69 normalized hippocampal
volumes (H, parts per thousand of baseline intracranial volume) and 67
with both. Each observed outcome requires a finite positive
`CogW2toW3` or `MRIW2toW3` respectively. Reconcile the published interval
counts and medians. Keep the 34 and 39 missing outcomes outside scoring.
Do not impute scores, intervals or return status. No common-case filter.

## Matched and mismatched intervals

For recipient i with wave-two value x, frozen annual rate r and observed
target y, define `L_i(t) = |clip(x + t r) − y| − |x − y|`. Clip C to
[0,12] and H to [0,1000] with no intermediate rounding. Negative values
favor the fitted rule over persistence. For each endpoint take all
ordered pairs of distinct observed people i,j. Keep tied interval values.
Average these three quantities over the same pairs.

| Arm | Paired loss |
| --- | --- |
| N, issued horizon | `L_i(4.5)` |
| A, own interval | `L_i(t_i)` |
| M, mismatched interval | `L_i(t_j)` |

The **primary contrast is A − M for H** (4,692 directed assignments).
C is descriptive (5,402 assignments). Negative values mean smaller
apparent error using the recipient's own realized interval. M is the
negative control for matching. It preserves the donor interval
distribution while holding recipient, target and rate fixed. It does
not assume exchangeability or yield a permutation test. Also report
M − N and A − N in their own endpoint units. Verify that the first two
components sum to A − N. Never pool endpoints or treat assignments as
independent observations.

## Paired uncertainty and controls

Use 5,000 draws with `Generator(PCG64(4856004))`. In each draw use
`integers(154, size=154, dtype=int64)` then
`integers(108, size=108, dtype=int64)`, shared by both endpoints.
Refit rates, centers, scales and intercepts on sampled development
histories. Apply to all original evaluation histories before masking.
Use evaluation multiplicities w and normalized ordered pair weights
`w_i w_j / sum_{a≠b}(w_a w_b)` on observed distinct people only. Exclude
every copy of the recipient from its donor set. This keeps donor and
recipient margins identical, including repeats. Form each contrast
within each draw. Use two-sided linear 2.5th and 97.5th percentiles
for all three contrasts. Intervals condition on this study and observed
follow-up. They cannot resolve informative missingness.

Check the point and first ten refits against augmented least squares
for raw rates and an independent explicit pair sum. Verify equal margins,
no self-pairs, horizon invariance of persistence and zero timing contrasts
with all intervals set to 4.5. Require agreement within 10⁻⁹ absolute
units internally and within 10⁻⁸ for N and previously rounded summaries.
Stop both endpoints on any mismatch, invalid value, changed source,
failed fit or draw without two distinct observed contributors. No redraw.

Require two fresh identical aggregate receipts in CPython 3.12.16 with
NumPy 2.2.6, one numerical thread, at most 160 MiB peak per process.
Pin this plan and code before private runs. Report aggregate arm means,
paired contrasts and limits to six decimals, prior support, provenance
and control outcomes only. No individual values, times, donor rows,
coefficients, bootstrap vectors, common-only or residual-group results.
