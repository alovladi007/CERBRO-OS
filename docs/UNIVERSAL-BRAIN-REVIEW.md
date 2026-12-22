# What Universal Brain Model can contribute to CEREBRO OS

Reviewed 20 December 2026 for the research workspace. Start with a cheap
signal-reconstruction control and a split audit. Reserve pretrained
comparisons for a separate research environment once exposure is resolved.
Open **Research laboratories → Foundation model validation** to inspect
the control experiment and recalculate pooled classification metrics.

## What we checked

* Banville et al., [Universal Brain Model, paper and appendices](https://github.com/facebookresearch/universal-brain/blob/8bb91c7dfe6336eb3839436aee4568d4b9bad0ed/paper/universal_brain_model.pdf).
  Verified PDF SHA-256 `7719f454614eb0ce5547ea691ca3a7163a29a3cee65a5f09e368f7b6b6357e51`.
  The [EEG study configuration](https://github.com/facebookresearch/universal-brain/blob/8bb91c7dfe6336eb3839436aee4568d4b9bad0ed/universal_brain/configs/eeg.yaml)
  at the same revision has SHA-256 `2499917abb305733a98c2c6b856f472ef8dcf2838ccac17f4f4821f89b55045f`.
  Both local copies matched the upstream Git blobs.
* The paper describes modality-specific patches and a shared transformer.
  Training masks 75% of brain tokens and also uses stimulus features where
  available. The full corpus spans 113,100 hours from 526 studies. Participant
  counts summed over studies can count a returning person twice. The
  evaluation covers 74 tasks and 132 device–task combinations. On 95
  combinations the dataset was excluded from pretraining. For the rest
  the authors describe holding out evaluation recordings by participant
  or stimulus. A top-three ranking on 73% of combinations is a ranking
  frequency. It gives no accuracy for our motor task.
* [Release and adapters](https://github.com/facebookresearch/universal-brain/tree/8bb91c7dfe6336eb3839436aee4568d4b9bad0ed)
  and [XTiny card](https://huggingface.co/facebook/universal-brain-xtiny).
  XTiny has 1.6M encoder parameters, roughly 46M including input layers
  and a 61,000-hour training corpus. The released XTiny through Base
  checkpoints describe protection of the primary test partitions only.
  A benchmark holdout does not establish independence of our folds.
  Keep MIT code permissions distinct from the released weights' CC BY-NC
  4.0 terms. Require separate dataset, model and derivative review before
  any reuse outside research. We imported no upstream code, weights,
  embeddings, stimulus models or dependencies into the app.
* [NeuralBench motor imagery](https://facebookresearch.github.io/neuroai/stable/neuralbench/tasks/eeg/motor_imagery.html)
  and [sleep staging](https://facebookresearch.github.io/neuroai/stable/neuralbench/tasks/eeg/sleep_stage.html)
  both specify subject partitions with validation and test ratio parameters
  of 0.2 and seed 33, scored by balanced accuracy. Freeze actual membership,
  software versions and recording exclusions before comparing results.
  The two ratio settings alone do not define final partition sizes.

## Cohort decisions

| Source | What transfers | Barrier to a direct comparison |
| --- | --- | --- |
| [PhysioNet](MOTOR-IMAGERY-PROTOCOL.md) | Cue timing, sequence controls and paired error tables | Schalk2004Bci2000 is in the extended training recipe. Its upstream alternative covers four classes. Our binary window spans 0.75–2.75 s. |
| [Graz and Cho](EEG-TRANSFER-RESULTS.md) | Independent sites for our frozen PhysioNet classifier | Tangermann2012Review and Cho2017Supporting appear in that recipe. Our Graz analysis selects hands. Cho uses separate hand blocks. Keep gain, eye and muscle checks. |
| [Dreyer et al.](https://doi.org/10.1038/s41597-023-02445-z) and [data](https://doi.org/10.5281/zenodo.8089820) | Best candidate for a separately frozen default motor replication | The recipe removes six re-recordings from 87 identifiers. Use 0.5–4.5 s and verify the exact test partition. Dreyer2026Proteus is a separate study label. Absence of Dreyer2023Large from one file cannot prove independence. |
| [Sleep Cassette](SLEEP-OVERLAP.md) | Five 30-second stage classes, context restricted to 30-minute wake margins | Check the exact Kemp release, paired nights, montage fallback and exclusions. Our 78 participants and participant folds cannot be assumed to match. Retain full-recording and time-only controls. |

CEREBRO recalculates pooled class recall and macro F1 from the same confusion
matrices as the existing views. These weight observations within class.
Person-averaged balanced accuracy elsewhere can differ. Preserve both
estimands. No pooled published model score enters these tables.

The [Dreyer event audit](DREYER-CUE-RESULTS.md) now provides a measured
cue-only control and verifies a release discrepancy. Keep EEG scoring
separate until event alignment, partitions and model exposure are checked.

## Experiments and safeguards

1. [Masked EEG baseline](MASKED-EEG-PLAN.md) and
   [predefined follow-up controls](MASKED-EEG-CONTROLS.md) use the
   half-second patch idea with original 160 Hz development trials.
   They measure recoverability of a statistic. Read
   [the results](MASKED-EEG-RESULTS.md) before interpreting a low error.
2. For a future frozen probe, register exact revision, dataset manifests,
   partition hashes, participant aliases, preprocessing and class mapping
   before feature extraction. Check recording and participant collisions
   with both probe training and known pretraining records. If the training
   inventory is unavailable, report exposure as unresolved. Never fill a
   gap with a no-overlap assertion. Fit transform, probe and calibration
   using training folds only. Keep the same accepted rows for each control,
   and resample people with all of their sessions together.
3. The release describes 200 Hz EEG and MEG inputs with eight-second
   windows and 0.5-second patches. The required geometry differs. iEEG
   uses 500 Hz with its own contact coordinates. fNIRS uses paired
   hemoglobin signals at 5 Hz, fMRI uses standard CIFTI time series at
   1 Hz. Both use 16-second windows and two-second patches with a
   five-second stimulus delay. The input calculator counts the unmasked
   grid only. A two-second EEG crop does not supply eight seconds of
   context. Do not pad it, expose neighboring cues or infer MNI positions
   silently. A connectivity matrix has no temporal samples for this model.
4. Keep the existing negative person-level connectome results visible.
   Agreement between group maps and performance of a shared encoder are
   different questions. Generalization across centers or devices needs
   held-out people and sites, independent of the map summaries.
