# Can another night identify the two EEG leads?

**A personal reference resolved 17 of 22 pairs. A pooled reference resolved 19.** In the [prespecified primary comparison](https://github.com/alovladi007/CERBRO-OS/blob/f4889eb9cba72c05778dd5c12c81716210ca733d/docs/SLEEP-ROUTING-PLAN.md), the personal advantage was −9.09 percentage points. The paired 95% interval ran from −31.82 to +18.18 points. These data leave the direction uncertain. A change of reference night reversed the ranking.

Open **Research laboratories → Signal reliability → Identify leads across nights** at `/app/#research-labs/sleep-routing`. The page compares decisions at both file orders and all three margins. The download contains the [six aggregate comparisons](SLEEP-ROUTING-RESULTS.json). It contains no EEG traces, individual results or file names from the recordings.

## What the two results count

A person contributed a pair of nights and two presentations of the same target. One preserved the reported Fpz-Cz and Pz-Oz order. The other exchanged the leads in software. The costs used two signal characteristics per lead. Labels identified the expected answer and were withheld from the assignment rule. No synchronized reference or technician sleep stage was used for matching.

The personal template used the other recording from the same study code. The pooled template took the coordinate medians across the corresponding recordings from the other 21 people. For the primary comparison, both templates worked for 14 people. Only the personal template worked for three, and only the pooled template for five. Everyone had at least one successful match. Picking the better method separately for each person would use the expected answer.

| Reference → target code | Minimum gap | Personal correct / wrong / undecided | Pooled correct / wrong / undecided | Personal minus pooled, points |
| --- | ---: | ---: | ---: | ---: |
| 1 → 2, primary | 0.05 | 17 / 0 / 5 | 19 / 0 / 3 | −9.09 |
| 1 → 2 | 0.00 | 19 / 1 / 2 | 19 / 0 / 3 | 0.00 |
| 1 → 2 | 0.20 | 12 / 0 / 10 | 9 / 0 / 13 | +13.64 |
| 2 → 1 | 0.05 | 17 / 0 / 5 | 14 / 0 / 8 | +13.64 |
| 2 → 1 | 0.00 | 19 / 1 / 2 | 15 / 2 / 5 | +18.18 |
| 2 → 1 | 0.20 | 12 / 0 / 10 | 12 / 0 / 10 | 0.00 |

Each row counts the same 22 people. Exchanging the inputs reverses the cost difference exactly. A wrong decision therefore produces a false alarm on the unchanged order and a missed swap on the exchanged order. Abstaining on one presentation implies abstaining on both. Neither event earns credit. At a margin of zero, ties still cause abstention.

The personal comparison is symmetric in the two nights because it sums absolute differences. The pooled template changes with the reference set. Codes are file designations. No chronology or treatment was inferred. Only the primary comparison received an interval. The 10,000 paired draws hold fitted templates fixed, so they exclude the uncertainty from rebuilding the pooled reference. Outcomes can depend on recording quality, sleep composition and the specific subjects. Two nights per person do not measure stability across different hardware.

## What was checked

The operator verified the pinned public index, 44 recording and annotation pairs, clocks, calibrated EEG channel definitions and native mixed-rate layout. All 45,446 complete windows contributed 272,676,000 EEG measurements before exclusions. This reuses the [night viewer](SLEEP-TELEMETRY-VIEWER.md) inputs. The earlier EEG count already includes these measurements. There were 430 trailing seconds across the recordings.

Python and JavaScript independently evaluated 272,676 integer sums, one at each of three lags per lead per 30-second window. They matched exactly. Each reader includes differences that cross the original 10-second record boundaries. No difference crosses a window boundary. A zero sum anywhere in the six values removed the entire window. The 2,237 joint exclusions left 43,209 valid windows. This support differs from the sleep classifier because the matching rule uses neither its amplitude screen nor its annotation exclusions.

For each lead we divided each sum by its number of sample pairs and took the natural log ratios of the 1-to-10 and 10-to-50 sample lag means. A fixed additive offset cancels in the differences and a nonzero scale cancels in each ratio. That invariance permits exact integer accumulation from calibrated channels. It cannot establish the physical gain or verify that a wiring fault occurred. These exploratory results should not control an acquisition device.

## Replay from authorized local inputs

The [operator revision](https://github.com/alovladi007/CERBRO-OS/commit/df99cec3677767224d11e3ccc6472ab7d8fdbd2c) followed the published plan. Use the approved private directories from the [mixed-rate reader instructions](SLEEP-TELEMETRY-VIEWER.md), Node v24.24.0, Python 3.12.16 and NumPy 2.3.5 on little-endian Linux. The operator makes no downloads. Keep the original files and both new result files outside the checkout in separate access-controlled locations.

```sh
set -euC
umask 077
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 OMP_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python -I -B scripts/sleep_routing.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/routing-a.json"
python -I -B scripts/sleep_routing.py "$CASSETTE" "$TELEMETRY" > "$PRIVATE/routing-b.json"
cmp "$PRIVATE/routing-a.json" "$PRIVATE/routing-b.json"
cmp "$PRIVATE/routing-a.json" docs/SLEEP-ROUTING-RESULTS.json
```

Two independent process launches on December 29, 2026 returned identical 4,976-byte files. SHA-256 was `be979ff4de8e3cc8b81b275f3642fbd9aae23c9635320815a735240ef32fccf5`. The launches took 59.272 and 47.391 seconds, respectively, and used 41.239 and 41.096 CPU seconds. The largest child-process resident measurement across the two was 38,292 KiB. It does not measure combined memory across processes.

Run the generated checks with `python -I -B tests/test_sleep_routing.py`, `python -I -B tests/test_sleep_routing_scores.py` and `node --test --test-concurrency=1 tests/sleep-routing*.test.mjs`. The browser check is `python -B tests/sleep-routing-browser.py`. The browser verifies the published interval and aggregate identities. It lacks the individual rows needed to resample them.

Kemp B (2013), [Sleep-EDF Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, Open Data Commons Attribution License 1.0.
