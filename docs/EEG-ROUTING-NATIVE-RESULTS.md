# EEG routing with a synchronized reference

## Decision on December 29, 2026

Keep the original absolute-margin rule as the default. Offer the relative-margin rule as an explicit research option under **Research laboratories → Signal reliability → Inspect signal quality**. The amended engineering comparison passed its stated checks. The observations concern known perturbations to recorded EEG. No device calibration, hardware certification or participant-independent generalization follows.

The [first protocol](EEG-ROUTING-REPEAT-PLAN.md) stopped because the resting baseline and the task clocks disagreed for three participants. It yielded no report. Before restarting the whole analysis we [specified a new control](EEG-ROUTING-NATIVE-PLAN.md) from a separate movement run for everyone. Concordance checks on runs 03, 07 and 08 succeeded for 106 trios at 160 Hz and three at 128 Hz. Each of the 327 files was verified against the release index. These are the same people and a subset of the same recordings as the [archive audit](EEG-RELIABILITY.md). No samples were resampled or imputed.

## Paired comparisons

Each cell counts people out of 109. A recovered swap requires both correct source channels at zero lag. The separate FC3 delay must equal five native samples. The complete map requires ten exact matches.

| Condition | Original swaps | Experimental swaps | Difference in percentage points (95% interval) | Delays, original → experimental | Complete maps, original → experimental |
| --- | ---: | ---: | ---: | ---: | ---: |
| Imagery 08, 1 µV, primary | 56 | 106 | +45.87 (36.70 to 55.05) | 93 → 109 | 51 → 106 |
| Movement 03, 1 µV | 55 | 106 | +46.79 (37.61 to 55.96) | 91 → 109 | 50 → 106 |
| Imagery 08, 5 µV | 35 | 69 | +31.19 (22.02 to 40.37) | 72 → 84 | 29 → 68 |
| Movement 03, 5 µV | 40 | 75 | +32.11 (23.85 to 41.28) | 68 → 82 | 36 → 72 |

In the primary test both rules recovered 56 swaps. Only the experimental rule recovered another 50. Neither recovered three. No swaps were unique to the original rule. These differences reflect fewer abstentions. Neither method made a wrong accepted assignment in the fault conditions. Increased noise left 41 and 37 people without a complete experimental map. Results on the two tasks are dependent. The 10,000 resamples used a common set of person indices and percentile limits, with no multiplicity adjustment. Other endpoints are descriptive.

## Controls

Both rules declined every match with nonconcurrent signals. The original rule made erroneous assignments for two people in the movement run when two inputs contained noisy copies of C4. The experimental rule made no wrong assignments in the five control conditions in either run. It still abstained on at least one channel in three synchronized no-fault windows on each run. Zero wrong control assignments for 109 independent people in a single condition and run yields a one-sided exact 95% upper bound of 2.71% per person. The observed zero cannot rule out future errors.

The two implementations agreed on 30,520 decisions including abstentions from 1,526 constructed windows. The latter number is coincidentally equal to the total recording count of the full source archive. A window here means one combination of person, condition and task. See the [raw aggregate](../web/lib/routing-native-evidence.mjs) or download its original JSON from **Compare routing rules**. The browser checks the digest, denominators, paired counts and decision gates before display.

## Reproduction

Use NumPy 2.3.5, Node and an authorized private EEGMMIDB cache containing the pinned release manifest and 327 source files described above. The program has no fetch step. Run from the repository root.

```sh
umask 077
python -B scripts/routing_native.py "$EEG_CACHE" > "$PRIVATE/routing.json"
sha256sum "$PRIVATE/routing.json"
node --test tests/routing-native.test.mjs tests/routing-recording.test.mjs
```

Expected SHA-256 of the UTF-8 JSON including its final newline is `f9251ee547c6211c72fc3fc5e85d3c30f482e3507c2a962db54a3e1354d26799`. Changing the input digest, study plan, numerical dependency or either frozen implementation can invalidate comparison. The local CSV workflow reports one-based column positions. It requires four equal quarters for the experimental rule and reports matched error over the same interior samples only on complete mappings. It never modifies incoming waveforms.

Uses information from Schalk G (2009), [EEG Motor Movement/Imagery Dataset](https://doi.org/10.13026/C28G6P), PhysioNet 1.0.0, ODC-By 1.0. All recording files, participant rows and generated arrays remain outside the repository.
