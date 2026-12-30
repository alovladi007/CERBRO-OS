# How many EEG decisions had to change between runs?

The December 23 and 24 Cho results differ by just two correct trials in total. Yet **at least 58 after-cue decisions had to differ** if both runs scored the same labeled trials. Correct left classifications rose from 3,415 to 3,445 while correct right classifications fell from 1,331 to 1,303. The changes of 30 and 28 work in opposite directions.

This retrospective audit uses the released confusion matrices. It adds no participants, measurements or training runs. Matching trial identities is an assumption from the [shared protocol](EEG-ENCODER-PROTOCOL.md). The public reports cannot establish it independently.

## Inspect the ranges offline

Open **Research laboratories → Study inventory → Rebuilt EEG model** at `/app/#research-labs/study-inventory/rebuild`. Scroll to **How many predictions could differ?** Choose one of five published comparisons, then switch between the before-cue and after-cue windows. Each row shows the correct counts in date order and the range of possible disagreements for that row's trials. The bars use the same 0–100% scale across different trial totals.

The [browser calculation](../web/lib/encoder-cohort-audit.mjs) uses the two historical releases and the verified source rebuild. For a three-run comparison it checks every feasible overlap between the first two correct sets, then calculates the smallest and largest number of disagreements the third run can add. This checks the direct formula below by another method. **Save all comparisons** exports the complete audit only when the reconstructed bytes match the Python receipt's SHA-256. A failed comparison check leaves the independently verified source report available.

## What the counts permit

Each range gives the minimum and maximum number of trials on which the runs could disagree, conditional only on the two per-class correct counts for each run. These ranges are arithmetic bounds. They carry no confidence level and give no estimate of the most likely number of changes.

| Runs in December 2026 | Cohort | Trials | Before cue | After cue |
| --- | --- | ---: | ---: | ---: |
| 23 and 24 | PhysioNet | 1,918 | 10–1,822 | 5–1,197 |
| 23 and 24 | Graz | 2,346 | 2–2,278 | 17–2,309 |
| 23 and 24 | Cho | 9,676 | 129–4,709 | 58–5,464 |
| 23 and 29 | PhysioNet | 1,918 | 0–1,812 | 0–1,194 |
| 23, 24 and 29 | PhysioNet | 1,918 | 10–1,918 | 5–1,794 |

The last row counts a trial once if any of the three runs disagree. The repeated PhysioNet evaluations cover the same 43 people. Keep the trial totals separate. A trial count weights people according to their contributions, while the original balanced accuracy gives each person equal weight. The bounds ignore additional constraints such as participant-level scores, joint decisions with spatial EEG and bootstrap intervals. Those constraints could narrow the range.

The [December 29 PhysioNet report](EEG-COHORT-REPLAY.md) matches the [December 23 workbench](EEG-ENCODER-WORKBENCH.md) on all shared study fields checked here. Those fields include the three model summaries, paired differences, both joint error tables and the minimum, mean and maximum for each set of ten starts. Individual start scores were missing from the workbench summary. Equal aggregates leave individual decisions, checkpoint identities and the reason for the [December 24 differences](EEG-ENCODER-RESULTS.md#reconciliation) unresolved. Graz and Cho have no December 29 score in this audit.

## Derivation

Within one instructed side, let `n` be the trial count, `k` the number of binary classifiers and `hᵢ` the number correct for classifier `i`. With only two possible answers, classifiers disagree on a trial exactly when at least one is right and at least one is wrong.

- A classifier with the most correct answers must get at least `max(hᵢ) − min(hᵢ)` trials right that a classifier with the fewest correct answers gets wrong. Nesting the correct sets attains the minimum `max(hᵢ) − min(hᵢ)`.
- Each disagreement needs one correct and one incorrect decision. If `H` is the sum of the correct counts, the maximum is bounded by `min(n, H, k × n − H)`. To attain it, assign each classifier's hits to consecutive trial positions around a circle, starting immediately after the previous classifier's last hit. Each position receives either the floor or the ceiling of `H / n` hits. When `H ≤ n`, every hit occupies a different position. When `H ≥ (k − 1) × n`, every miss does. In between, every position has both a hit and a miss.

The left and right trial sets are disjoint, so their endpoints add. The [tests](../tests/test_eeg_cohort_audit.py) enumerate every possible pair and triple of binary classifiers on one through four trials and check both extrema.

## Reproduce from the checkout

Use Python 3.12 and Node 20 or later. Run from the repository root. No private study cache is required.

```sh
python -I -B scripts/eeg_cohort_audit.py --check
python -I -B tests/test_eeg_cohort_audit.py
```

The [audit script](../scripts/eeg_cohort_audit.py) verifies the published module fingerprints and both original December 29 JSON hashes. The existing [workspace reader](../web/lib/encoder-cohort.mjs) independently checks the linkage, scoring method, spatial comparator, model summaries and joint counts. Omitting `--check` prints the full [audit record](EEG-COHORT-AUDIT.json). Use the [paired execution procedure](EEG-COHORT-SESSION.md) to score an authorized local cohort.

The data credits are Schalk G (2009), [PhysioNet EEGMMIDB v1.0.0](https://doi.org/10.13026/C28G6P), ODC-By 1.0, [Graz University of Technology, BNCI 001-2014](https://bnci-horizon-2020.eu/database/data-sets), CC BY-ND 4.0, and [Cho et al. (2017), GigaDB](https://doi.org/10.5524/100295). This is research on directional cues. It establishes no clinical use or voluntary control.
