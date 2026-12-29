# Stage changes still carry more model errors after matching the rating and night

The combined EEG and eye-movement model disagreed with the technician more often just after a rated change. The excess error rate was **21.65 percentage points** before matching and **13.15 points** after matching the current stage and recording night (95% bootstrap interval 9.68 to 16.65). The primary comparison included 4,361 of 4,364 changes. Restricting comparisons to the same quarter of the same night gave **11.42 points** (7.99 to 14.81). Both designs had eligible comparisons in all 44 nights.

The [analysis plan](SLEEP-STAGE-MIX-PLAN.md) was published in `6959007574f4902e34df608f85554a77c8bc9a00` before examining these new contrasts. It specifies a descriptive comparison of historical Sleep Telemetry ratings. No target data entered classifier training.

## What accounts for the smaller gap?

The mean error rate was 43.37% at changes and 21.72% during stable stages. Removing the three changes without a same-stage comparator increased the gap by only 0.05 points. Reweighting stable epochs to have the same stage mix as the supported changes reduced the gap by 8.55 points. The reweighted stable error rate rose to 30.26%. The remaining difference could reflect rating ambiguity, proximity to a boundary, recording conditions or other factors.

| Mean across people, both nights weighted equally | Same stage and night | Also same recording quarter |
| --- | ---: | ---: |
| Changes with a stable comparison | 99.90% (99.74 to 100.00) | 96.50% (95.05 to 97.77) |
| Error at supported changes | 43.42% (41.35 to 45.78) | 43.65% (41.51 to 45.99) |
| Standardized stable error | 30.26% (26.99 to 33.98) | 32.23% (28.90 to 35.89) |
| Excess against all stable epochs, points | 21.70 (19.33 to 24.08) | 21.93 (19.51 to 24.39) |
| Shift from dropping unsupported changes, points | +0.05 (0.00 to 0.13) | +0.28 (−0.16 to +0.76) |
| Shift from reweighting stable epochs, points | −8.55 (−11.57 to −5.57) | −10.51 (−13.43 to −7.57) |
| Excess against standardized stable epochs, points | **13.15 (9.68 to 16.65)** | **11.42 (7.99 to 14.81)** |

Parentheses show separate 95% paired percentile intervals. The crude difference across all changes and stable epochs was 21.65 points (19.28 to 24.04). Differences use the original unrounded estimates.

## How much could the missing comparisons matter?

| Excess over all 4,364 changes, in percentage points | Same stage and night | Also same recording quarter |
| --- | ---: | ---: |
| Lower bound (95% interval for this endpoint) | 13.04 (9.55 to 16.51) | 8.72 (5.55 to 11.78) |
| Upper bound (95% interval for this endpoint) | 13.14 (9.68 to 16.63) | 12.21 (8.88 to 15.62) |

The primary supported comparison is slightly above the upper bound for all changes. This is possible because the denominators differ. The model classified all three changes excluded from the primary comparison correctly. Even assigning zero comparator errors to those three changes slightly reduces the average excess. The quarter restriction leaves 122 changes without comparators and produces a wider range.

| Current stage | All changes | Supported by stage | Supported by stage and quarter | All stable | Unpaired |
| --- | ---: | ---: | ---: | ---: | ---: |
| Wake | 429 | 428 | 376 | 2,316 | 428 |
| Stage 1 | 1,012 | 1,012 | 987 | 2,050 | 325 |
| Stage 2 | 1,683 | 1,683 | 1,683 | 17,763 | 151 |
| Deep | 895 | 893 | 857 | 5,466 | 15 |
| REM | 345 | 345 | 339 | 6,446 | 511 |
| Total | 4,364 | 4,361 | 4,242 | 34,041 | 1,430 |

The primary design used 34,037 stable epochs in 215 matched stage and night groups. The sensitivity design used 33,615 in 677 matched stage, night and quarter groups. The [aggregate report](../web/lib/sleep-stage-mix-evidence.mjs) gives every group total by current stage, including model errors, eligible comparator counts and nights with support. These pooled counts alone cannot reproduce the paired estimates or intervals.

## Reading the estimates

The outcome is disagreement between the technician’s stage and the EEG plus horizontal EOG classifier on a retained 30-second epoch. A change requires a different rating at the preceding original epoch. A missing predecessor, including the start of a recording or an intervening exclusion, leaves the epoch unpaired. Stages 3 and 4 form one class. All estimates here apply to full recordings.

A supported change has at least one stable epoch with the same current rating in the same night. The sensitivity comparison also requires the same quarter of original recording time. The stable comparator is the mean error rate among all eligible stable epochs in the stratum. Weight those rates by the number of supported changes. Each night contributes equally within person and each of 22 people contributes equally overall. Consequently the reported mean support and error rates can differ from the fractions obtained by pooling integer counts. The same comparator can contribute to more than one change. Counts of eligible stable epochs count each once.

The bounds include every change. They assign an error probability of one or zero to each unavailable comparator. Their width reflects gaps in support. A separate paired bootstrap resamples people with both nights together 10,000 times at seed 820. The intervals summarize variation across people conditional on the fixed model, existing ratings and recordings. Separate intervals for the endpoints carry no simultaneous coverage guarantee.

## Checks and limitations

The offline replay reproduced the pinned 408,916 training epochs from 153 Sleep Cassette recordings and fit the unchanged classifiers on those development data only. The external study contributed 44 evaluation nights. The recording and annotation hashes matched the earlier two-reader audit. This replay used its published calibration and alignment checks without rerunning MNE. Complete target epochs numbered 45,446. Removing 2,672 unscored, 83 movement and 2,856 amplitude exclusions left 39,835 retained epochs. Another 430 seconds lay outside complete epochs.

The two numerical solvers agreed on every prediction. All four full-recording confusion matrices, both models’ confusion matrices in all three adjacency groups, paired stage counts and all 25 ordered transition cells matched the published evidence before estimating new contrasts. A second count reconstructed the original epoch grid, including holes. Exact fractional calculations per change verified the weighting. Multiplicity weights and direct resampling agreed to absolute tolerance 1e-14.

These are secondary descriptive results from the same historical ratings and recordings used in the [transition study](SLEEP-TRANSITIONS-PLAN.md). They cannot distinguish physiological changes, rating ambiguity, segment duration, timing or signal quality. A label change is defined after prediction. The analysis does not validate forecasting, establish causality, assess medication or support clinical use.

## Reproduction

Use the [frozen transfer environment](../scripts/requirements-transfer.txt) and the existing private Sleep-EDF caches outside the repository. Set `P` to their parent directory. The script uses one numerical thread, reads one recording at a time, makes no network requests and emits only aggregate JSON. The comparison below checks that the entire report agrees with the public [evidence module](../web/lib/sleep-stage-mix-evidence.mjs).

```sh
umask 077
python tests/test_sleep_stage_mix.py
python scripts/sleep_stage_mix.py "$P/cassette" "$P/telemetry" > "$P/stage-mix.json"
node --input-type=module - "$P/stage-mix.json" <<'JS'
import { readFileSync } from 'node:fs';
import { deepStrictEqual } from 'node:assert';
import { stageMix } from './web/lib/sleep-stage-mix-evidence.mjs';
deepStrictEqual(JSON.parse(readFileSync(process.argv[2], 'utf8')), stageMix);
JS
```

Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, DOI 10.13026/C2X676, ODC Attribution 1.0. No new people or recordings were added.

## Inspect the comparison in the workspace

Open **Errors at sleep stage changes** at `#research-labs/sleep-stage-mix`. The three interval lines use a common zero-to-25 percentage point scale. Change **Match on** to inspect how restricting comparisons to the same recording quarter affects support, error rates, paired contrasts and the bounds for missing comparisons. **Current rating** filters only the pooled count table. The public release contains no participant-level records from which to calculate new stage-specific intervals.

**Export full aggregate JSON** always exports both designs and all five stages, independent of the controls. The browser validates the source study, every pooled stage total, paired arithmetic and exact compact JSON fingerprint before enabling export. The SHA-256 of that compact export is `87955a43217514c252762792caaffb7136efb621f48ccd06875f6de08e69ab9d`. Whitespace in the pretty-printed CLI report differs.

Run `node --test tests/sleep-stage-mix.test.mjs` to exercise the numerical checks. The keyboard workflow, two viewport widths and exported digest are covered by `python tests/sleep-stage-mix-browser.py` with Playwright and Chromium installed.
