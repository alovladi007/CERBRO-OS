# How close in time were differing neonatal EEG labels?

Across 57 recordings with at least one disagreement, **18.54%** of disagreements on average had a positive mark from the other observer within five seconds (95% bootstrap interval 12.50% to 25.15%). Every eligible recording counted equally. All three observers agreed throughout the other 22 recordings, leaving the proximity fraction undefined there.

Shifting the comparison labels in time gave a mean proximity of 14.79%. The original minus shifted difference was **+3.75 percentage points**, with an interval spanning zero (−4.42 to +12.19). The direction reversed when all disagreements counted equally. These results leave the contribution of timing differences uncertain.

The [analysis plan](NEONATAL-AGREEMENT-PLAN.md) was published at `5640a28f4b61e2a7d73736eab1907c52b56b4609` before accessing any annotation files. This is a retrospective comparison of three independent experts' labels. It sets no reference standard and makes no inference about individual patients or clinical decisions.

## Agreement depends on what counts equally

| Measure | Equal-recording mean | 95% interval | Contributed / undefined | Pooled across pairs and seconds |
| --- | ---: | ---: | ---: | ---: |
| All ratings | 94.23% | 92.14 to 96.06% | 79 / 0 | 94.28% |
| Positive-specific agreement | 56.49% | 46.61 to 66.05% | 57 / 22 | 78.88% |
| Negative-specific agreement | 95.08% | 92.88 to 96.92% | 79 / 0 | 96.69% |

A positive label means that an expert marked seizure activity during a particular second. A zero is an explicit absence of a mark. Positive-specific agreement is the share of positive ratings paired with another positive in the pair comparisons. Count two positives for each jointly positive pair and one for each disagreement. The analogous negative measure counts zeros.

Most seconds had three zeros, which contributes to high overall agreement. The pooled positive-specific measure gives recordings with more positive labels greater influence. Its value exceeded the recording mean by 22.38 percentage points. The 22 recordings with no positive ratings contributed to overall and negative-specific agreement. Their positive-specific agreement has a zero denominator.

| Observer pair | Disagreements | All ratings | Positive-specific | Negative-specific | Within five seconds of a positive |
| --- | ---: | ---: | ---: | ---: | ---: |
| A and B | 24,848 | 93.83% | 77.66% | 96.42% | 10.10% |
| A and C | 17,193 | 95.73% | 82.88% | 97.56% | 13.30% |
| B and C | 27,125 | 93.27% | 76.57% | 96.07% | 11.64% |

Each pair covers 402,825 simultaneous seconds. Observers appear in two pairs, so the rows are dependent. There were 328,983 seconds with zero positive ratings, 23,230 with one, 11,353 with two and 39,259 with all three. Each split vote produces two pair disagreements. The 34,583 non-unanimous seconds therefore account for 69,166 pair disagreements.

## Proximity at three time scales

At each disagreement, look for a positive label from the observer who supplied the zero. The radius extends in both directions and includes its endpoints. This does not change any original rating. A nearby mark may be associated with several disagreements or a different event.

| Radius | Close disagreements | Pooled fraction | Recording mean | 95% interval |
| --- | ---: | ---: | ---: | ---: |
| One second | 2,045 | 2.96% | 5.78% | 3.63 to 8.26% |
| Five seconds, primary | 7,953 | 11.50% | 18.54% | 12.50 to 25.15% |
| Ten seconds | 13,162 | 19.03% | 26.05% | 18.59 to 33.92% |

The remaining 56,004 pair disagreements had no nearby positive from that observer within ten seconds. These are seconds across pairs. They cannot count distinct events. All three intervals use the same 57 eligible recordings.

## Why the shifted comparison reverses

| Five-second comparison | Equal-recording mean | 95% interval | Pooled |
| --- | ---: | ---: | ---: |
| Original marks | 18.54% | 12.50 to 25.15% | 11.50% |
| Displaced marks | 14.79% | 8.81 to 21.45% | 23.11% |
| Original minus displaced, points | +3.75 | −4.42 to +12.19 | −11.61 |

The control held each disagreement time fixed and rotated the zero-rating observer's binary series forward by half the complete interval length, rounded down. All 69,166 disagreement seconds met the minimum interval length. After rotation, 15,982 had a positive mark nearby. Pooling weights recordings by their number of disagreements. That weighting reverses the sign of the contrast compared with weighting the 57 recordings equally.

This diagnostic preserves the number of positive marks and may create an artificial join. Unlike the original comparison, the shifted label can be positive at the center itself. The shifted rate is no estimate of chance agreement. No matching of distinct events or assessment of individual observer performance was attempted.

## Release, coverage and checks

Nathan Stevenson, Karoliina Tapani, Leena Lauronen and Sampsa Vanhatalo, [A dataset of neonatal EEG recordings with seizures annotations, Zenodo v4](https://doi.org/10.5281/zenodo.4940267), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [release record](https://zenodo.org/records/4940267) lists the corrected observer A CSV, checksums and license. The [Scientific Data descriptor](https://doi.org/10.1038/sdata.2019.39) describes the 79 recordings, independent observers and one-second annotation grid. This work derives new agreement statistics and timing controls. No clinical information or EEG recordings were downloaded.

The three CSV exports, including corrected observer A, contained 3,653,592 cells after the headers. All 2,445,117 blank cells lay outside the original durations. All 1,208,475 binary ratings matched the MATLAB copy under one consistent observer ordering. No rating was missing inside a recording. All 402,825 timeline seconds had common support. With three observers, the numbers of individual ratings and pair comparisons happen to be equal. Both describe the same observations.

Nearest-positive distances, direct clipped windows and a separate convolution of the observer tracks weighted by positive vote count agreed. The 95% percentile intervals use 10,000 resamples of the eligible recordings at seed 79031, keeping times and observers together and comparing paired control fractions within recording. Direct indexing and multiplicity weighting agreed within 1e−14. The intervals describe recording variation conditional on this team. They have no adjustment for multiple comparisons. They cannot establish the accuracy of a clinical label or generalization to other teams.

## Reproduction

Use Python 3.12 with NumPy 2.3.5 and SciPy 1.17.0 in the [transfer environment](../scripts/requirements-transfer.txt). Set `P` to a private directory outside the repository. The first command after setup requests only the four licensed annotation files when missing. Skip the acquisition command for an existing verified cache. The offline study requires all four files because both formats proved accessible.

```sh
umask 077
export CEREBRO_NEONATAL_CACHE="$P/neonatal-agreement"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python scripts/neonatal_source.py "$CEREBRO_NEONATAL_CACHE"
python scripts/neonatal_agreement.py "$CEREBRO_NEONATAL_CACHE" > "$P/neonatal-group.json"
python tests/test_neonatal_agreement.py
node --test tests/neonatal-agreement.test.mjs
```

The complete [aggregate evidence](../web/lib/neonatal-agreement-evidence.mjs) includes SHA-256 digests of all four inputs. Two offline runs produced the same indented JSON with SHA-256 `776ba39dd2be4d9dcb5ffa8cf0872a11a357574a0da165ce02af12e03f828d13`. The Python tests use the optional cache variable to compare a complete local replay to the shipped aggregate. With the variable unset, only the private replay is skipped.

In the workspace, open **Neonatal EEG observer agreement** at `#research-labs/neonatal-agreement`. Select the observers and radius. Individual pairs show pooled comparisons. Only the combined view includes the recording-level intervals. **Export full aggregate JSON** returns all comparisons, with compact JSON SHA-256 `2266dde6df3fbdae18e1fd6033dd08f85689b96ce6cc4562fcc880fe14aa24d4`. Its whitespace differs from the offline report. The keyboard, mobile and export checks are in `tests/neonatal-agreement-browser.py`.
