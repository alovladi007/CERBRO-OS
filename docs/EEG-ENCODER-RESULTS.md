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
