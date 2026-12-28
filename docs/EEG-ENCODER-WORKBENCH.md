# Workbench evaluation · December 23, 2026 · 3dffa24

This is the separate workbench run. [Compare both evaluations](EEG-ENCODER-RESULTS.md#reconciliation).

The [frozen protocol](EEG-ENCODER-PROTOCOL.md) trained on 2,692 trials
from 60 PhysioNet participants. This was a clean run of 100 fits, with no
reuse of the earlier 91-fit or 9-fit inventories. Each of the five folds
completed ten paired starts. Replaying the selected validation losses gave
maximum absolute differences of 7.23 × 10⁻⁹ or less with NumPy and
2.23 × 10⁻¹⁶ or less with PyTorch.

| Evaluation | People | Trials | Before cue | After cue | Spatial | After minus spatial, points (95% interval) |
|---|---:|---:|---:|---:|---:|---:|
| PhysioNet holdout | 43 | 1,918 | 51.44% | 68.91% | 59.00% | +9.91 (+5.25 to +14.52) |
| Graz | 9 | 2,346 | 48.96% | 51.33% | 64.71% | −13.38 (−21.40 to −5.29) |
| Cho | 50 | 9,676 | 49.72% | 49.11% | 59.32% | −10.21 (−14.27 to −6.39) |

Balanced accuracy weights each participant equally and averages recall for
the two sides within each person. Conditional intervals use 10,000 paired
participant draws at seed 742. They omit retraining variation. Both external
after-minus-before intervals include zero. Retain the spatial comparator
for external work. Directional cues may contribute to classification.
The studies differ in acquisition and protocol. These results cannot
identify the cause of transfer failure or establish decoding of intent.

## Same-trial comparison against spatial EEG

| Study | Both correct | Corrected by encoder | Lost by encoder | Both wrong |
|---|---:|---:|---:|---:|
| PhysioNet | 807 | 514 | 327 | 270 |
| Graz | 858 | 342 | 670 | 476 |
| Cho | 2,719 | 2,027 | 3,018 | 1,912 |

A second scoring run reproduced the full report. Independent probability
sums and bootstrap frequency weights checked the decisions and intervals.
These counts describe observed overlap. Raw net counts weight individual
trials and cannot reproduce the person-balanced estimates.

Follow the protocol and name the NumPy validation report
`independent.json`, the scoring report `encoder.json` and the second
paired report `joint.json` within the private directory. Run
`node scripts/export_encoder_results.mjs "$P"` to obtain the reduced
evidence module. The browser view also provides pre-cue overlap and
variation across training starts. Source attribution is in the module
and the [transfer study](EEG-TRANSFER-RESULTS.md).
