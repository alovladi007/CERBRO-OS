# Learned EEG encoder: results

The [frozen protocol](EEG-ENCODER-PROTOCOL.md) asked whether a small neural network trained on PhysioNet
transfers to EEG recorded elsewhere. **It does not.** It beat the simple spatial model on new people from the
same dataset, and performed at chance on both outside datasets, where the simple model still worked.

## Scores

Balanced accuracy for left against right cues, averaged over people. Chance is 50%. The encoder and the
spatial model were scored on the same trials.

| Cohort | People | Trials | Encoder before cue | Encoder after cue (95% interval) | Spatial model after cue |
| --- | ---: | ---: | ---: | ---: | ---: |
| PhysioNet holdout | 43 | 1,918 | 51.55% | 68.76% (64.97% to 72.56%) | 59.00% |
| Graz | 9 | 2,346 | 48.88% | 50.60% (41.53% to 59.73%) | 64.71% |
| Cho | 50 | 9,676 | 49.52% | 49.13% (46.63% to 51.58%) | 59.32% |

Paired changes in percentage points, with 95% intervals from 10,000 resamples of people with the fits held fixed:

| Cohort | After minus before cue | Encoder minus spatial model | Range across ten training starts |
| --- | ---: | ---: | ---: |
| PhysioNet holdout | +17.21 (+12.85 to +21.54) | +9.76 (+5.04 to +14.44) | 67.38% to 70.20% |
| Graz | +1.72 (-7.74 to +10.87) | -14.10 (-21.97 to -6.10) | 46.34% to 55.65% |
| Cho | -0.39 (-3.01 to +2.21) | -10.19 (-14.23 to -6.40) | 48.61% to 49.88% |

## What this means

- Accuracy on held-out people from the training dataset did not predict accuracy on other equipment.
- Before the cue the encoder was close to chance in all three cohorts.
- We did not test why it failed. Recording equipment, filtering, cue design and participants all differ
  between datasets, and this design cannot separate them. We changed nothing after seeing the scores.
- These are directional cues. Even above-chance scores can reflect responses to the cue, not intention.
- Exploratory: the protocol was written after the Graz spatial results were known. Ten starts are repeated
  training runs, not independent studies. No clinical use.

## How it was checked

All 100 fits (50 starts, before and after the cue) were trained from newly downloaded PhysioNet recordings at commit
`ff1de84`, and all were complete before any held-out recording was scored. Training used the committed `fit`
function unchanged, split over three processes.

- The structural audit found 50 complete pairs, 10 in each fold.
- Validation losses were recomputed in PyTorch (largest difference 3.3e-16) and separately in
  NumPy (5.7e-09, limit 1e-6).
- The scorer reproduced the original spatial confusion matrix in every cohort.
- It ran on Python 3.13 with PyTorch 2.8.0 for CPU, not the reference Python 3.12.
- These are our own checks. No [outside laboratory](INDEPENDENT-VALIDATION.md) has repeated them.

The aggregate report is in [`web/lib/encoder-evaluation.mjs`](../web/lib/encoder-evaluation.mjs) and appears under
**Research laboratories → Study inventory**. Recordings, model weights and per-person scores are not published.

Sources: Schalk G (2009), [EEGMMIDB v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, ODC-By 1.0.
[BNCI 001-2014](https://bnci-horizon-2020.eu/database/data-sets), Graz University of Technology, CC BY-ND 4.0.
[Cho et al. (2017)](https://doi.org/10.5524/100295), GigaDB.

## Reconciliation

Two complete training runs used the same protocol and the same 60-person,
2,692-trial training fingerprint. These reports cover overlapping evaluation
cohorts. Treat the December 24 publication as the historical reference for
[CEEG-FU1](EEG-FOLLOWUP.md) and retain the [December 23 workbench](EEG-ENCODER-WORKBENCH.md)
as a separate rebuild. Neither the 91-fit inventory nor the partial 9-fit
recovery contributes a third result.

| Participant-mean balanced accuracy | [Dec 23 workbench](https://github.com/alovladi007/CERBRO-OS/commit/3dffa24a5c5c16e828c2b88b5148f8b2eb4cb07d) | [Dec 24 main](https://github.com/alovladi007/CERBRO-OS/commit/e629428da59d6daa3c13f300ef596f94eab7037e) | Main minus workbench (percentage points) |
|---|---:|---:|---:|
| PhysioNet holdout | 68.91% | 68.76% | −0.147 |
| Graz | 51.33% | 50.60% | −0.728 |
| Cho | 49.11% | 49.13% | +0.015 |

The [comparison](../web/lib/encoder-comparison.mjs) subtracts full-precision
post-cue estimates. It checks protocol, training hash, cohort and class
counts, paired starts and the spatial baseline. All three spatial confusion
matrices match exactly. The pre-cue selected epoch range ends at 38 on the
workbench and 29 on main. The two reference files differ in serialization and display metadata. Their scientific inputs agree. The aggregate files cannot identify the cause of the prediction differences. Keep the two runs separate and avoid averaging their scores or treating them as independent observations.

## Reference file replay

The [replay receipt](EEG-REFERENCE-REPLAY.json) reproduces all four historical SHA-256 fingerprints using the two installed public group reports. Run `python -I -B scripts/eeg_reference_replay.py --check` with Node on the path. Or open **Study inventory → What matched between runs? → Rebuild four reference files**. The browser permits downloads only when all four fingerprints match.

| Reference | December 23 workbench | December 24 main | Reconciliation |
| --- | --- | --- | --- |
| PhysioNet and Graz | Full published display record | Python calculation report | Four additional fields on the workbench side describe file count, licence, DOI and source link. The other 15 top-level fields and every nested value match. |
| Cho | JavaScript number formatting | Python number formatting | The gain is written as 32 or 32.0 and the sign-flip probability as 0.00001 or 1e-05. Both represent identical values. All 17 fields agree. |

The historical scorer checks the protocol, participant and trial counts and spatial comparator. The extra fields and number spellings do not alter those checks. This reconstruction verifies reference content. It cannot authenticate old checkpoints, reproduce their individual decisions or establish why the chosen epochs differ. For that investigation, retain the original environments and per-seed checkpoint digests in private storage and replay identical trials in both environments. Protect all row-level
outputs. The **Study inventory** export includes the two reduced reports,
commit IDs and an explicit difference table. The paired correctness counts
belong to the workbench run only. No cross-run joint decisions were inferred.
