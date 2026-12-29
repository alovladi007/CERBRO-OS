# Where a third reader differed from an agreeing pair

Among the decisions selected for review, the third reader disagreed **9.44%** of the time on average when the selection favored seconds near a disagreement in the original pair. Random review with the same mix of agreed labels found **5.20%**. The difference was **+4.24 percentage points** (95% recording bootstrap interval +3.08 to +5.44). This was the primary comparison at 10% of agreed decisions.

The ordering only uses two readers. It gives priority to points where they agreed, but shortly before or after a time when they disagreed. The third reader's mark is revealed only after the order and sampling probabilities are fixed. We repeated this calculation with each reader in the third position. This is a retrospective comparison of three existing annotations, with no reference standard. The result identifies more differences in this sample. It cannot establish which person was right, whether an event occurred, how long a new review would take or what would happen with different readers.

## What does the budget buy?

| Expected review share | Proximity yield | Same-label random yield | Difference in points (95% interval) | Share of all differences found |
| ---: | ---: | ---: | ---: | ---: |
| 5% | 11.31% | 5.74% | +5.57 (+4.11 to +7.05) | 17.39% |
| **10%** | **9.44%** | **5.20%** | **+4.24 (+3.08 to +5.44)** | **28.28%** |
| 20% | 7.39% | 4.74% | +2.66 (+1.82 to +3.53) | 42.70% |

Yield means the expected fraction of reviewed decisions where the third reader differed. Each of 79 recordings counts equally after combining the three rotations within it. The last column pools the expected number of differences found across all recordings and divides by all 34,583 differences. The two statistics answer different questions. A small review budget concentrates disagreements, but also misses most of them. Even the 20% setting leaves 57.30% of differences outside the expected sample.

At 10%, unrestricted random sampling yielded 3.70% on average. Matching label mix increased this expectation to 5.20%. Reversing the proximity weights within each agreed label gave 5.04%. This reversal preserves the total review time for each label, although some weights are unchanged. The primary comparison therefore tests more than the tendency to select seconds marked positive by both readers. The sensitivity results reuse the recordings and do not establish an optimal budget.

## Why the counts exceed the duration

The 79 recordings have **402,825 simultaneous seconds** with three complete binary annotations apiece. They are the same [1,208,475 ratings](NEONATAL-AGREEMENT-RESULTS.md) used in the [interval comparison](NEONATAL-INTERVAL-RESULTS.md). Each unanimous second contributes three possible agreeing pairs. Each split vote contributes only one agreeing pair and exactly one third-reader difference. This yields 1,139,309 eligible pair decisions. These decisions are dependent and cannot be counted as additional seconds of EEG.

| Agreed label at 10% | Eligible decisions | Third reader differed | Expected selected | Expected differences found | Same-label random expectation |
| --- | ---: | ---: | ---: | ---: | ---: |
| Both zero | 1,010,179 | 23,230 | 89,122.08 | 5,474.78 | 2,325.34 |
| Both one | 129,130 | 11,353 | 24,808.82 | 4,306.04 | 2,868.93 |
| Combined | 1,139,309 | 34,583 | 113,930.90 | 9,780.82 | 5,194.27 |

At this budget, 236 of 237 recording and reader combinations had a fractional inclusion probability at the boundary. Every second tied for the remaining allocation gets the same probability. The table describes expectations, so fractions are meaningful and column totals can differ slightly after rounding. All 237 combinations had eligible decisions. For the 77 with no original pair disagreement, proximity reduces to random selection. All recordings contribute even when the third reader always agrees.

The pooled yield at 10% is 8.58%, compared with 9.44% for the equal-recording mean. The latter protects the primary estimate from being dominated by longer recordings. Ten thousand draws resampled the 79 intact recordings, keeping the three rotations together. Both draw indexing and multiplicity-weighted calculations agreed. Estimates describe these readers only. The intervals omit uncertainty from choosing other readers or sites.

## Verification and reproduction

The [plan](https://github.com/alovladi007/CERBRO-OS/blob/5198ddbd0d2469ec79be030ae4976eda95741f89/docs/NEONATAL-REVIEW-PLAN.md) was published before running the new analysis. The [operator](https://github.com/alovladi007/CERBRO-OS/blob/820556880e265d845a6170af75de6970bc947cda/scripts/neonatal_review.py) and generated tests were frozen next. The earlier rating and interval analyses were already known.

The [direct test suite](../tests/test_neonatal_review.py) covers budget arithmetic, empty comparisons, malformed inputs, label controls, paired resampling and time reversal. The [independent rational calculation](../tests/test_neonatal_review_oracle.py) reproduced all 677 generated comparisons across the three budgets within 1e-12, including all 584 ordered triples of one to three seconds and 81 individual changes on longer sequences.

Two offline passes of the same four verified local inputs on December 29, 2026 returned 0. The first took 4.433 seconds elapsed and 4.307 CPU seconds. The second took 5.713 seconds elapsed and 5.326 CPU seconds. The maximum process resident set across both launches was 62,240 KiB. The 10,039-byte [aggregate reports](NEONATAL-REVIEW-RESULTS.json) matched byte for byte including the trailing LF. SHA-256 was `a66260e452cec80b5cbc95714b4102bd6f7f2c91a3a28d7c9761f24e1baf9cfe`. Only one copy is published.

On the prescribed Linux CPU stack with CPython 3.12.16 and [pinned numerical packages](../scripts/requirements-transfer.txt), set `CPU` to one available logical CPU. Use the four approved annotation files in a private, canonical 0700 directory `ANNOTATIONS` outside all checkouts. Use an empty private directory `OUT` for output and set `PY` to the virtual environment's interpreter.

```bash
set -euC
umask 077
code=f46df00c9b667faf1ac37f75201bc6985fc94c7a9b7e86309695dffb0fbeaf0e
for pass in 1 2; do
  taskset -c "$CPU" "$PY" -I -B scripts/neonatal_review.py "$ANNOTATIONS" \
    --code-sha256 "$code" > "$OUT/pass-$pass.json"
done
cmp "$OUT/pass-1.json" "$OUT/pass-2.json"
cmp "$OUT/pass-1.json" docs/NEONATAL-REVIEW-RESULTS.json
```

Source credit goes to Nathan Stevenson, Karoliina Tapani, Leena Lauronen and Sampsa Vanhatalo, [Zenodo release 4](https://doi.org/10.5281/zenodo.4940267), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We verified the MATLAB and CSV exports and transformed the annotations into group counts and resampled comparisons. No raw observer tracks, clinical records or EEG waveforms are distributed.
