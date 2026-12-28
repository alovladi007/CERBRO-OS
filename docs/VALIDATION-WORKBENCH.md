# Human EEG validation workbench

December 20, 2026 · Research laboratories · Aggregate evidence only

## Start with the study question

| Question | Open in the app | Evidence and limits |
| --- | --- | --- |
| Did more errors change than the net score suggests? | Motor imagery | [Same-trial replay](IMAGERY-OVERLAP.md) on 1,918 held-out cues. Comparing after with before, 322 corrections and 260 losses gave 62 net. [Resampling sensitivity](IMAGERY-RESAMPLING.md) shows why a near-zero endpoint needs care. |
| Does spatial filtering transfer? | EEG transfer | [Paired errors and retraining](TRANSFER-PAIRS.md) on 2,346 Graz cues. The gain of 124 correct cues had a participant-balanced estimate of +5.23 points. The 10,000-draw training and test interval included zero. |
| Which comparisons have actual pairs? | Hand-cue sensitivity | [Overlap checks](CUE-OVERLAP-RESULTS.md) distinguish nine measured pairs from eleven bounded comparisons on the two complete test cohorts. Other cohorts retain only their own margins. [Class proportions and ties](EEG-SENSITIVITY.md) are hypothetical. |
| How much does EOG add to EEG? | Sleep-stage sensitivity | [Original forests](SLEEP-FOREST-PAIRS.md) gained 7,259 correct ratings. [Linear models](SLEEP-LINEAR-RESULTS.md) gained 8,575 on the same 408,916 epochs. [Joint comparison](SLEEP-CHANNELS.md) resamples each person with all four predictions together. |
| Can schedule information predict hand cues? | Foundation model validation | [Dreyer audit](DREYER-CUE-RESULTS.md) found 67.70% balanced accuracy from run and cue position on 19,312 instructions. [Transfer controls](DREYER-TRANSFER-RESULTS.md) test how much structure survives a change of schedule. No EEG entered these rules. |
| What can a model recover without labels? | Foundation model validation | [Sensor reconstruction](MASKED-EEG-RESULTS.md) checks 2,692 development trials. Reducing amplitude error by 97.15% after the cue does not imply similar decoding accuracy. |
| Are the group maps robust to site selection? | Atlas alignment | [Different centers](ATLAS-CENTERS-RESULTS.md) gave mean adjusted Desikan correlation 0.3516. [Robustness checks](ATLAS-ROBUSTNESS.md) do not establish spatial significance or individual prediction. |

## Independent checks and remaining limits

1. Use the [offline input audit](EVIDENCE-AUDIT.md) before rerunning a
   study. Source recordings, feature caches, checkpoints, prediction
   files, participant linkage and restart state belong in private storage
   outside Git and the preview.
2. Each linked result gives its protocol, relevant attribution and
   reproduction steps. Numerical agreement between implementations checks
   arithmetic on shared data. A new site or new participants are needed
   for external validation. Keep training variability separate from
   conditional intervals on fixed predictions.
3. The [encoder protocol](EEG-ENCODER-PROTOCOL.md) requires all 100
   completed fits and independent checks of the selected epochs. Both [completed runs](EEG-ENCODER-RESULTS.md#reconciliation) supersede the historical incomplete inventories.
4. Read the [Universal Brain Model review](UNIVERSAL-BRAIN-REVIEW.md)
   and [exposure audit](PRETRAINING-EXPOSURE.md) before introducing
   pretrained comparisons. Training exposure remains unresolved. Keep
   code, weights and each dataset under their respective terms.
5. For a release check, run the JavaScript tests on a complete checkout.
   The original model tests require the project's existing model assets.
   The additional cue integer verification uses only checked-in aggregate
   tables. The Python study tests use generated data or public aggregate
   references. Browser interactions are specified in
   [the route suite](../tests/routes-browser.py). A static deployment
   alone does not verify keyboard behavior in a live browser.
