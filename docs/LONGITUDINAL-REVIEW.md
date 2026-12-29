# Longitudinal review

This research workflow asks whether an early slope improves a later forecast over carrying the most recent measurement forward. It reports within-person change, attendance, missing values, repeat-measure alignment and held-out forecast errors. It does not diagnose, estimate treatment effects or establish neurological progression.

## Public cohort

The release uses [Tsanas A and Little M (2009), Parkinsons Telemonitoring, UCI Machine Learning Repository](https://doi.org/10.24432/C5ZS3N), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The source publication is Tsanas, Little, McSharry and Ramig (2010), *Accurate Telemonitoring of Parkinson’s Disease Progression by Noninvasive Speech Tests*, IEEE Transactions on Biomedical Engineering. Credit applies to the underlying dataset. The visit construction and aggregate comparisons below are new analyses.

The [UCI documentation](https://archive.ics.uci.edu/dataset/189/parkinsons+telemonitoring) identifies the clinician scores as interpolated. We exclude both UPDRS columns. The outcome is the recorded voice feature HNR in the source table's units. No raw waveforms, imaging, cognition or adjudicated disease outcomes were available for this analysis.

All 5,875 rows from 42 participants entered the accounting. Twelve rows had negative recruitment-relative times and 2,036 other rows lay outside the selected windows. The 3,827 remaining rows contributed 646 person-days. We took the median HNR on each day, then the median across days within each visit window. The visit day is the median observed integer day. This gives each day the same influence regardless of the recording count. Every person contributed all three windows, yielding 126 summaries. This design says nothing about why specific recordings were missed.

SHA-256 ordering of the ASCII string `longitudinal-uci-189-v1|` followed by the original participant number assigns the first 21 people to development and the remaining 21 to evaluation. This is a retrospective comparison in a single cohort. The split provides no independent-site validation.

| Evaluation result | Mean | 95% participant interval |
|---|---:|---:|
| Final HNR minus baseline | 0.785 | −0.217 to 1.787 |
| Difference in absolute error, individual slope minus last value | 0.918 | −0.064 to 1.900 |
| Difference in absolute error, group slope minus last value | −0.011 | −0.093 to 0.072 |

Mean absolute errors were 0.951 for the last observed value, 1.869 for personal slopes and 0.940 for the development slope. Both error-difference intervals include zero. The observed mean baseline-to-final span was 149.86 days in evaluation. A day-180 target uses a window around that day. The result is neither an exact 180-day change nor an independent assessment of clinical progression.

## Local study format

Use an authorized pseudonymized CSV, without quotes, free text, identifiers or dates. Choose one exact header.

```text
person,partition,visit,day,value
person,partition,visit,day,imaging,cognition
```

* Preserve one stable code for every person across visits, including people with missing outcomes. The parser accepts 1–48 ASCII letters, digits, hyphens or underscores, starting with a letter or digit. It rejects case variants and partition crossings. It cannot detect different aliases for one person or hidden prior exposure.
* Freeze the `development` and `evaluation` partitions before looking at forecasts. At least five people must appear in each. Use one row per person and visit, ordered chronologically within person. An empty outcome is missing. Omit absent visits. People without any visit row cannot enter the denominator.
* Select target day D from 30 to 3,650 before import. Visit 0 uses [0, D/6), visit 1 uses [D/3, 2D/3) and visit 2 uses [5D/6, 7D/6). At D = 180 these are [0, 30), [60, 120) and [150, 210). The importer rejects unscheduled rows and duplicates. Summarize repeated recordings under the study protocol before import.
* Use consistent measurement units and elapsed days from the same study origin. Imaging and cognition on one row must be genuinely aligned at the same visit. No date matching or automatic imputation takes place. Each outcome has its own observed groups. The separate overlap table counts both measures together.
* The local CSV limit is 3 MiB, 60,000 visits and 256 characters per row. Raw data stay in the tab and are excluded from project storage, logs and exports. Aggregate counts may remain sensitive. Review local policy and possible disclosure by differencing before sharing any report.

## Analysis rules and limits

Each pair contributes one final-minus-baseline difference and one elapsed-time-adjusted rate. Attrition among people with observed baseline separates absent final visits from attended visits with a blank outcome. The analysis counts returns after interim gaps separately. When both retention groups have at least five observed baselines, it also reports their baseline means.

Forecasts use the same evaluation participants with three observed values. The individual slope comes from the first two observations. The development model uses the mean of the early slopes among development participants only, including those without a final value. Both predictions start at the evaluation participant's interim measurement and extrapolate to D. Neither model uses the actual final attendance day or any final value when forming its prediction. The benchmark keeps the interim measurement unchanged. A negative paired difference in absolute error favors the slope.

For independent participants the approximate 95% interval is the participant mean plus or minus the two-sided Student critical value times the sample standard error. Each paired difference is computed before averaging. Estimates with fewer than five contributions are suppressed. Intervals also require ten people and nonzero variance. Intervals condition on the development slope and observed follow-up. They do not address cluster dependence, informative dropout, repeat testing, residual confounding or training variability.

## Reproduce

Use Node 20 or newer and Python 3.12. The Python reader checks both the archive and the original table against pinned digests. It passes visit summaries over an in-memory pipe to the same browser analysis module. A separate Python calculation verifies visit counts, endpoint changes and three forecast errors before emitting aggregate JSON in a JavaScript module.

```sh
umask 077
mkdir -p "$HOME/cerebro-longitudinal"
cd "$HOME/cerebro-longitudinal"
curl --fail --location 'https://archive.ics.uci.edu/static/public/189/parkinsons+telemonitoring.zip' --output uci.zip
cd -
python scripts/longitudinal_uci.py "$HOME/cerebro-longitudinal/uci.zip" > "$HOME/cerebro-longitudinal/review.mjs"
cmp "$HOME/cerebro-longitudinal/review.mjs" web/lib/longitudinal-review-evidence.mjs
node --test tests/longitudinal-review.test.mjs
```

Review numerical and version differences before adopting any new output. Never execute imported reports as code.
