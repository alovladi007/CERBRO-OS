# How much of the change in sleep classifier gain comes from the mix of stages?

December 30, 2026 · Exploratory comparison of published aggregates

The [Cassette linear study](SLEEP-LINEAR-RESULTS.md), [stage counts](SLEEP-LINEAR-STAGES-RESULTS.md), [Telemetry transfer](SLEEP-TELEMETRY-PLAN.md), [checkpoint](SLEEP-CHECKPOINT-RESULTS.md) and [coverage study](SLEEP-COVERAGE-RESULTS.md) are known, including their stage totals and model scores. Fix the following calculations before deriving the cross-study decomposition. This analysis uses no new subjects, predictions, exclusions or fits.

## Question and scope

How did the change in agreement from adding horizontal eye movement (EOG) to EEG differ between the two published **linear** comparisons? Use full recordings first, then repeat within the existing 30-minute sleep context. Context selection depends on historical ratings. Do not condition on any new labels. The [older class-share tool](EEG-SENSITIVITY.md) describes a separate forest comparison.

Use only retained 30-second epochs with their original reference stages, ordered wake, stage 1, stage 2, stages 3 and 4 together, REM. Cassette contains predictions for held-out folds of the original study. Telemetry contains predictions after refitting on all Cassette development data. The studies differ in recording conditions, people, treatment mixture, model training sets and stage composition. Changes in gain within a stage cannot be assigned to any one of these causes.

Pool epochs. Never count epochs as independent people or reconstruct a participant-level interval from these totals. Preserve the original equal-person results, including their intervals, in the original studies. Keep the 153 Cassette nights from 78 people and the 44 Telemetry nights from 22 people separate. The aggregates cannot exclude overlap of participants between releases.

## Arithmetic

For each study and stage let p be that stage's share and g its recall gain, computed as (corrected − lost) / stage count. Verify this independently as the difference in correct predictions divided by the same count. Let G(p,g) be the weighted sum of stage gains at shares p. Use C for Cassette and T for Telemetry.

1. Tabulate all four combinations of the two observed share vectors and the two observed gain vectors. Report both observed pooled gains, their difference T minus C, and both gains under equal shares as a check. The crossed combinations are arithmetic scenarios, with within-stage gains fixed.
2. To partition the difference, first change shares then gains. Repeat in reverse order. Report both paths. The primary composition contribution is the average change attributable to shares across these two paths. Its stage terms are (pT − pC) × (gT + gC) / 2. The within-stage contribution uses (gT − gC) × (pT + pC) / 2. Report each stage's contributions and their sums. Verify additivity and both paths with exact fractions. A large cancellation makes the net difference an unreliable denominator, so report percentage points directly.
3. For full recordings only, repeat the decomposition using the **rated** Telemetry stage shares and unknown gains on the amplitude exclusions. Keep Cassette fixed. For a stage with retained net n, m exclusions and r rated epochs the all-rated gain lies between (n − m) / r and (n + m) / r. Unknown stages, movement and partial epochs stay outside this calculation. Bound the all-rated gain, the gain difference, both symmetric contributions and the Telemetry gain standardized to Cassette shares. Enumerate the 32 endpoint combinations and check each range independently by the signs of its linear coefficients. Match published pooled coverage bounds. These are hypothetical limits on missing decisions. Separate extrema may require different assignments and must not be added.

Use exact rational arithmetic on counts throughout, converting to floating point only to serialize or inspect previously published floating point summaries. A tolerance of 1e-12 applies to those checks. Verify paired counts, model margins, observation totals, context nesting, source commitments, full and context Telemetry confusion matrices against the checkpoint, and rated versus excluded counts against coverage. Fail closed before output on any discrepancy. Compare two complete offline runs byte for byte and independently reproduce the results from the pinned aggregates. Report unfavorable and ambiguous findings.

## Pinned inputs

SHA-256 over the original bytes in the repository, including final line endings.

```text
51f1213bc13dc354c764b1f7ee0b16a3962c7e6aa58a35f0bea838e26f6b5256  docs/SLEEP-CHECKPOINT-RESULTS.json
c813d6a20f555d551a1741d991ee8778982d26535dee986d3c8cd0aff3a203c4  docs/SLEEP-COVERAGE-RESULTS.json
82f7118e983c39a0fe84253575e96e6eccc795385faeda3e970a26ffb5930521  web/lib/sleep-linear-evidence.mjs
b5d82f880053b3af62193ef46910cc0d513e90b9951dce1eb78e4f183f27c1a5  web/lib/sleep-linear-stages-evidence.mjs
8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990  web/lib/sleep-telemetry-evidence.mjs
```

Uses information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://doi.org/10.13026/C2X676), PhysioNet, [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/). The analysis is descriptive. It does not estimate individual response, diagnose sleep disorders or validate a clinical device.
