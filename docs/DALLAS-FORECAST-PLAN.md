# Can an earlier MRI measurement help forecast later word recall?

## Research question and timing

Freeze this plan before obtaining any participant rows or workbooks.
We have inspected study documentation, the variable dictionaries, public
manifests, file sizes and published acquisition methods. This is an
exploratory reanalysis of existing data. The study team and others have
already investigated associations between structure and cognitive change.

**Primary comparison.** Does adding a hippocampal volume measure to age
and delayed recall reduce the absolute error of predicting the next
delayed recall score? Use the first-to-second-wave transition in a
development group. Use only second-wave and earlier history to predict
third-wave scores in a disjoint evaluation group. Compare the same
forecasts against simply carrying the previous score forward.

**Secondary comparison.** Reverse the roles of the two measurements
and forecast the normalized hippocampal volume. Report the entire
comparison even if the primary question has an unfavorable result.
The outcomes are research task scores and image summaries. They cannot
establish onset or progression of a disease.

## Permissions and fixed source

Use [Park et al., Dallas Lifespan Brain Study](https://doi.org/10.18112/openneuro.ds004856.v1.3.0),
OpenNeuro ds004856 version 1.3.0. The [release metadata](https://github.com/OpenNeuroDatasets/ds004856/blob/077d0a4e4f32b7c18e3628893a96708ef24e1178/dataset_description.json)
and [release README](https://github.com/OpenNeuroDatasets/ds004856/blob/077d0a4e4f32b7c18e3628893a96708ef24e1178/README)
declare [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
Park DC et al., [Scientific Data 12, 846 (2025)](https://doi.org/10.1038/s41597-025-04847-7)
report oversight by the University of Texas Southwestern Medical Center
and separate consent for open-access retention and future analysis.
The authors acknowledge support from the National Institute on Aging
(5R37AG-006265-27 and RC1AG036199). Credit the authors and participants.
Use [OpenNeuro's public access terms](https://docs.openneuro.org/policy/general.html).
No further registration or data use agreement is specified for this
version. Stop if access becomes restricted or the release terms change.
CC0 does not give permission to identify participants or waive privacy.

Use only the following files from [commit 077d0a4](https://github.com/OpenNeuroDatasets/ds004856/tree/077d0a4e4f32b7c18e3628893a96708ef24e1178).
The four ordinary files have Git blob IDs. The workbook SHA-256 and
sizes come from the publisher's Git annex pointers. Verify before
reading measurements and include all file SHA-256 values in the report.

| File | Bytes | Frozen digest |
| --- | ---: | --- |
| README | 20685 | `ebbc907385e6cf1511c77fe5d2a8cc5ac22a1c08` |
| dataset_description.json | 1409 | `57cf9755301ae3f2e604b4e417df1ebcf238f7d5` |
| participants.json | 6958 | `1d6f51e9dc006f6f726e1ed98f385e4286faef96` |
| participants.tsv | 65202 | `7fe4d8c7ba3527f0f1546fce4dfa0b388555b1a5` |
| derivatives/cognition/Construct4_EpisodicMemory.xlsx | 658773 | `6760fa7b5901e9ba931755b47a7c75b806dc607f1de19b8275a9c6e791953bec` |
| derivatives/brainsummary/Template_Structural_MRI.xlsx | 2653261 | `4de326963652a08a8b0ca5c2d9c2828b464ac10d6b279941faeee30a53b1b94f` |

Keep the originals private in an owner-only 0700 directory outside the
checkout, under 100 MB. Read only the fields specified below from these
mixed tables. Execute no workbook expressions, linked resources or code.
Use no clinical screening scores, diagnoses, genetic information, PET
measurements, surveys, raw scans or task materials. Do not report
identifiers, raw values, exact visit records, individual forecasts or
coefficients. Publish counts, aggregate summaries, methods and tests.
Use one numerical thread and bounded workbook parsing without extracting
archives to disk.

## Linkage and variables

Use the [participant dictionary](https://github.com/OpenNeuroDatasets/ds004856/blob/077d0a4e4f32b7c18e3628893a96708ef24e1178/participants.json)
and the authors' *Keys to the Kingdom* variable guide in the paper's
supplementary information. Select fields by documented meaning and
heading. Allow cosmetic differences in case, whitespace, punctuation,
a wave suffix or an unambiguous expansion of a documented name.
Stop an affected branch on ambiguous field selection. Record the actual
selected headings. Never use column position to guess a measurement.

* Start with all unique roster `participant_id` entries. Join the
  workbook subject number (`S#`) and wave (1, 2 or 3). Normalize only
  the numeric subject key, allowing the BIDS prefix, leading zeroes and
  integer spreadsheet formatting. Do not match by age, row order or
  secondary identifiers. Require unambiguous wave information in the
  field or explicitly named worksheet. Reject duplicate entries within
  a source measure and wave. Report unmatched coverage and keep all
  roster entries in the denominator. Do not assign workbook-only rows
  to another identifier.
* From the roster use the cognitive ages at waves 1 and 2 (`AgeCog_W1`,
  `AgeCog_W2`) and elapsed years `CogW1toW2` and `MRIW1toW2`.
  Use `CogW2toW3` and `MRIW2toW3` only to describe observed return
  intervals after prediction. Do not use actual third-wave ages, timing,
  outcomes or attendance in any eligibility decision for issuing a
  forecast. Do not substitute a nominal time for a missing early interval.
* Cognitive outcome C is `HopDelayRcll15`, the count of words correctly
  recalled after a delay on the Hopkins verbal learning task. Require an
  integer 0–12. Keep a valid observed score if other task components are
  missing. This endpoint was not administered to every baseline participant.
* Use `LhHippocampusVol` and `RhHippocampusVol` in the subcortical volume
  table and **wave 1 only** `TotalIntracranialVol` in the global table.
  Require finite positive volumes within the guide's limits (99,999 per
  side and 2,500,000 for the denominator). Define H at every wave as
  1,000 times the sum of the two sides divided by that person's baseline
  intracranial volume. Require H in (0, 1,000]. The unit is parts per
  thousand of the baseline volume. The fixed denominator prevents a
  later head-size estimate from changing earlier values.
* Retain the authors' distinction between `xx` for nonreturn and `NA`
  or empty cells for missing measurements. Use `HasData` where supplied
  (1 returned, 2 did not return). Distinguish explicit nonreturn, a
  missing row or uncertain attendance, an attended but unavailable
  measurement, conflicting flags or invalid values, and a usable value.
  A recorded visit can lack one modality. Do not infer nonreturn from
  a missing score alone. Exclude conflicting or invalid values from
  scoring and report counts. Do not impute measurements. Treat zero
  recalled words as observed. Report availability by modality and their
  overlap at each wave, including observed returns after an interim gap.

## Split, eligibility and issue time

Order all roster identifiers once by SHA-256 of the ASCII prefix
`cerebro-dallas-forward-v1|` followed by the canonical decimal subject
number. Put the first floor(0.60 × roster size) into development and
all remaining identifiers into evaluation. Keep every wave together.
Allocate before any filtering or examination of attendance or values.
This split uses neither outcomes nor demographics.

Require both C and H at waves 1 and 2, finite cognitive ages 18–110
at both waves, and each first-to-second interval in [1, 10] years.
Apply the same rule in both partitions. Report losses from incomplete
early history and from missing or out-of-range timing or age. Retain
all eligible development participants, including those without any
third-wave observation. Require at least 40 eligible development
identifiers for model fitting.

The issue point is **completion of the second wave**, once both
measurements and earlier intervals are available. They refer to the
same study wave and need not have been collected on the same day.
The authors describe approximately four to five years between waves.
Use a fixed forecast horizon of 4.5 years. The target is the actual
next recorded wave, even if its date differs from the nominal horizon.
Actual follow-up timing and missingness are known only at evaluation.
This is retrospective transfer between transitions. Calendar ordering
of different participants' visits and real-time availability of curated
measurements cannot be verified.

## Frozen predictions

Evaluate each outcome Y (C first, H second) on its own observed
third-wave group. Its annual early rate is (Y2 − Y1) divided by that
outcome's reported interval. Fit the following rules on the development
partition alone. Issue all predictions for the full eligible evaluation
group before using their third-wave outcomes.

1. **Persistence.** Use Y2 unchanged.
2. **Personal slope.** Add 4.5 times the person's early rate to Y2.
3. **Group slope.** Add 4.5 times the mean development rate to Y2.
4. **Age and same measure.** Fit the development early rate on age at
   wave 1 and Y1. Apply the coefficients to age at wave 2 and Y2.
5. **Age and both measures.** Add the other first-wave measurement
   to rule 4 during fitting and the other second-wave measurement at
   application. For C this asks what H adds. For H it asks what C adds.

Rules 4 and 5 use linear ridge regression with an unpenalized intercept,
minimizing the **sum** of squared errors plus 10 times the squared
coefficient norm. Center predictors at development wave 1 means and
scale by population standard deviations, using scale 1 for a constant
predictor. Apply the same centers and scales to evaluation wave 2.
Add 4.5 times the predicted rate to Y2. Clip all forecasts to [0, 12]
for C or [0, 1,000] for H. Keep continuous forecasts without rounding.
No hyperparameter search, additional adjustment, feature selection
or access to third-wave data is allowed during fitting. Check the
point forecasts independently using augmented least squares.

## Effects, uncertainty and incomplete follow-up

Report mean absolute error in outcome units for all five rules, and the
paired mean difference in absolute error of each alternative minus
persistence. The primary contrast is rule 5 minus rule 4 for C, paired
within each evaluation identifier with an observed C3. A negative value
means lower error with MRI. The reverse H comparison is descriptive.
Report mean signed prediction error as forecast minus observation.
Require at least 25 observed evaluation identifiers per outcome. Keep
the available and unavailable denominators separate. No multiplicity
or confirmatory claim.

Use 5,000 independent participant bootstrap draws per outcome, with
NumPy PCG64 seeds 4856001 for C and 4856002 for H. In each draw resample
eligible development identifiers and observed evaluation identifiers
separately with replacement in the frozen order, preserving all waves,
refitting both regressions and the group slope, and keeping forecasts
paired. Report two-sided 95% linear percentile intervals for mean
absolute errors, contrasts versus persistence and rule 5 minus rule 4.
The intervals condition on the study and observed evaluation outcomes.

For eligible evaluation identifiers report third-wave availability
separately for C, H and both, plus the absence reasons above. Within
each outcome compare second-wave means of that outcome in people with
and without observed targets when both groups contain at least ten.
Suppress descriptive means from smaller cells. Do not infer why a visit
or assessment is missing.

For every forecast contrast above, bound the **full eligible evaluation
group** effect. For a missing target y, the paired loss difference
`|a − y| − |b − y|` lies between minus and plus `|a − b|`. Both limits
are attainable at the ends of the allowed target range for the clipped
forecasts, or approached at the lower limit for H. Sum observed paired
differences and subtract or add these missing-target distances, then
divide by the entire forecastable group size. These are worst-case
bounds, distinct from bootstrap intervals. Do not assign synthetic
outcomes, assume random dropout or extrapolate to people missing early
history.

## Limits on interpretation

All data come from one study and one site. The authors report a newer
3 T scanner at the third wave. Measurement shifts, repeat testing,
selective participation and different return intervals can affect
prediction errors. The released FreeSurfer 5.3 summaries were processed
cross-sectionally with manual quality review. We cannot audit whether
reviewers had access to later visits. No longitudinal PET templates,
whole-cohort score normalization or later-wave feature construction are
used. No compatible independent site with these same three repeated
measurements and unrestricted reuse has been verified. The results
cannot establish external validity, causation, neurodegeneration or
clinical performance.
