# What changed when the same 67 people supplied both outcomes?

For those with both wave-three measurements, the forecast using age, recall and MRI had a lower mean absolute error for hippocampal volume than carrying the last measurement forward. The recall comparison remained uncertain. Changing from each outcome's available group to the same 67 people gave no clear change in either error difference. **Missing outcomes could still reverse both full-group comparisons.**

This [prespecified sensitivity](DALLAS-COMPLETE-CASE-PLAN.md) reuses the [original Dallas study](DALLAS-FORECAST-RESULTS.md). The original primary comparison added MRI to a model already using age and recall. Here the comparator carries the last recorded value forward. A gain against that simpler rule cannot establish the value of adding MRI to another model.

## Compare the same forecasts

The development split supplied 154 people. The rate model learned changes between waves one and two. Each of 108 eligible evaluation participants received both forecasts at wave two for a nominal 4.5-year horizon. Actual follow-up times varied. At wave three, 74 people had recall, 69 had MRI and 67 had both. A common wave need not mean a common visit date.

For each person, subtract the absolute error of carrying the last value forward from the absolute error of the age-and-both-measures rule. Average these paired differences. Negative values favor the fitted rule. MRI units are parts per thousand of baseline intracranial volume. Recall units are words.

| Outcome | All available, published mean | Same 67, mean range | Same 67, 95% interval | Change from all available, range | Change, 95% interval |
| --- | ---: | ---: | ---: | ---: | ---: |
| Delayed recall | −0.13033 | −0.15 to −0.10 | −0.55 to +0.40 | −0.05 to +0.05 | −0.15 to +0.15 |
| Hippocampal volume | −0.07464 | −0.08 to −0.07 | −0.13 to −0.02 | −0.01 to +0.01 | −0.03 to +0.01 |

Mean ranges are disclosure limits. They identify the reporting interval containing the estimate. The associated 95% intervals describe resampling uncertainty. We report the means in bins of 0.05 words or 0.01 MRI units to limit what subtraction from the earlier tables can reveal about small groups. Change ranges use the same bins. Interval endpoints round outward.

The 5,000 paired bootstrap draws resampled all 154 eligible development and all 108 evaluation participants. Each draw kept each person's two outcomes and return pattern together. We refit the model, made predictions and only then applied observation masks. The common-group and available-outcome estimates share people, so we formed their difference inside each draw. An independent solver checked the first ten refits. Both change intervals include zero. This does not establish equivalent performance or remove selection bias.

## How large a difference among missing observations would erase the advantage?

Keep every known outcome, including those outside the common group. Hold both forecasts fixed. Divide the negative of the sum of observed paired differences by the number of unknown outcomes. This gives the mean difference among the unknown outcomes that would make the full comparison tie.

| Outcome | Missing of 108 | Missing-group mean needed to tie | Possible missing-group means | Full-group bounds |
| --- | ---: | ---: | ---: | ---: |
| Delayed recall | 34 | +0.2836 | −1.3349 to +1.3349 | −0.50954 to +0.33094 |
| Hippocampal volume | 39 | +0.1321 | −0.3184 to +0.3184 | −0.16267 to +0.06729 |

Each person's difference in absolute errors can be no larger in magnitude than the separation of their forecasts. Both break-even values fall strictly inside the corresponding envelopes. The unobserved outcomes could therefore change the ranking. These bounds assign no probability to those possibilities. Selective return, scanner changes, repeated testing and uncertainty about when curated inputs were available further limit interpretation. This single-site sensitivity supplies no additional participants or independent validation.

## Reproduction and credit

The [analysis plan](https://github.com/alovladi007/CERBRO-OS/commit/e3a4ed0a35194f2de595093acdf1dc7f863955a8) preceded the new comparison. [The replay code](https://github.com/alovladi007/CERBRO-OS/commit/af00220db2c9d44634b87d6cdaf52366ddddb6bb) verifies nine source objects and reproduces the original aggregate byte for byte before computing this result. Two fresh single-threaded CPython 3.12.16 processes with NumPy 2.2.6 returned the same [aggregate JSON](DALLAS-COMPLETE-CASE-RESULTS.json), SHA-256 `f7f38ee747f43f19625bdaf347e848f2eaf8bd46c7c4d276db4afb6dc9efc016`. Elapsed times were 12.32 and 14.12 seconds on a shared host. Peak child memory across both runs was 55,668 KiB.

For an authorized owner-only input directory using the original filenames, run the following command from the repository root with the pinned regression environment.

```sh
OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1 \
  python -I -B scripts/dallas_complete_case.py "$CEREBRO_DALLAS_CACHE" --verify
```

Credit goes to the Dallas Lifespan Brain Study participants and [Park DC et al.](https://doi.org/10.1038/s41597-025-04847-7). The [OpenNeuro v1.3.0 release](https://doi.org/10.18112/openneuro.ds004856.v1.3.0) supplied the roster, dictionary and structural workbook. The v1.3.0 episodic workbook still fails the heading check. The [recorded correction](DALLAS-FORECAST-AMENDMENT.md) uses the [v1.2.0 episodic workbook](https://doi.org/10.18112/openneuro.ds004856.v1.2.0) for recall. The source carries CC0 1.0 terms. This report releases aggregate computations only.
