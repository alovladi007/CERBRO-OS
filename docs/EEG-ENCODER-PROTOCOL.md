# Learned spatiotemporal EEG representation transfer

Exploratory comparison written after the [original spatial transfer](EEG-TRANSFER-PROTOCOL.md).
We already know the Graz results including the eye-channel warning. No model in this
comparison had been trained when this was written, and Cho outcomes were unknown.
The finished evaluation is in the [results](EEG-ENCODER-RESULTS.md). We ask if a learned
encoder transfers across acquisition systems and whether it also predicts the
instructed side from the preceding fixation period.

* Use the same retained trials, shared ten channels, class coding and pre/post
  windows as the frozen studies, including [Cho](CHO-TRANSFER-PROTOCOL.md).
  Require exact agreement with their trial counts and per-trial target labels.
  Resample only within each two-second window to 160 Hz with SciPy polyphase
  filtering. Subtract the across-channel mean at each time, remove each channel's
  temporal mean, scale jointly by the window RMS and clip to ±8. Never normalize
  across participants or across the two sides. Use identical preprocessing in
  all centers. No input includes eye or muscle electrodes.
* Fit only on PhysioNet training participants. Order eligible people by the original
  split hash, and assign rank modulo five as an inner validation fold. Keep all
  trials from a person together. No tuning with source holdout or external people.
* Use a compact temporal convolutional filter bank (8 filters, width 41, valid),
  batch normalization, per-filter spatial convolution spanning the ten electrodes
  (two projections each), batch normalization, ELU, average pool by four,
  dropout 0.25, depthwise temporal width 15 with same padding, pointwise
  mixing into 16 channels, batch normalization and ELU. Pool by five, apply
  dropout 0.25 and a binary linear readout. Use AdamW, learning rate 0.001,
  decay 0.01, shuffled batches of 64, binary cross-entropy, 40 epochs.
* Train paired pre- and post-cue models on the same five folds using ten
  starts per fold (seeds 6100 through 6149 in fold-major order). Select the
  earliest checkpoint minimizing mean per-person validation log loss, on
  training-cohort people only. Freeze all fits before any test scoring. For
  each window average probabilities across all 50 models, threshold at 0.5.
  Also report variability among ten five-fold ensembles, keeping the same
  start index across folds. Repeated starts are not independent participants.
* Report person-mean balanced accuracy and confusion in each external study and
  on source holdout. Pair with pre-cue and original spatial scores for each
  participant. Use 10,000 conditional percentile resamples (seed 742). No
  confirmatory hypothesis tests or claims of intent. Describe the results even
  if the neural network fails. No fits or examples included in releases.
* Keep temporary checkpoints in an operator-only private directory outside the
  project, written as numeric arrays. Record training manifests, verify before
  replay, never deserialize executable model objects. Do not send weights or
  participant data to any server.

## Running the comparison

Follow the [acquisition and training data guide](EEG-TRANSFER-RESULTS.md)
first, including the Cho section and both reference JSON files. Install
the CPU build of PyTorch 2.8.0 alongside the pinned transfer environment.
Use an operator-only directory outside the repository.

```sh
umask 077
export OPENBLAS_NUM_THREADS=1
python scripts/eeg_encoder.py "$P/phys" "$P/enc"
python scripts/eeg_training_cache.py stage "$P/phys" "$P/enc-input.npz"
python scripts/eeg_encoder_score.py "$P/phys" "$P/graz" "$P/cho" "$P/enc" "$P/graz.json" "$P/cho.json" --training-cache "$P/enc-input.npz" > "$P/encoder.json"
```

Rerunning the first command checks every completed fit and resumes missing
ones. An interrupted fit restarts from its original seed. Stage the training
cache once, skipping that step if the verified file already exists. The
scorer rechecks the pinned cache, all 100 checkpoint structures and all
[inner validation losses](EVIDENCE-AUDIT.md#replay-selected-epochs)
before opening any evaluation recordings or reference reports. It checks
the two reference protocols and records their file digests. Use the same
CPU stack for replay. Never load weights from an untrusted source.

For each study the scorer checks participant and trial counts and reproduces
the original spatial confusion matrix. It verifies one-to-one matching of
source participants and compares labels, pre-cue and post-cue spectral
features and spatial features within each participant. The Cho reader
transforms one recording at a time. Inference keeps the original 128-trial
batch boundaries, including batches spanning people. Batch normalization
uses frozen statistics. The probability matrix stays in memory only for
the current study. Generated fixtures compare streamed and whole-array
predictions exactly, including a short last batch. They also exercise all
three study paths without opening any recordings.

On hosts with intermittent resource limits, substitute
`python scripts/eeg_encoder_resume.py "$P/phys" "$P/enc"` for training.
It checks finished fits with the same reader. It also saves a separate
numeric snapshot after each epoch containing the current weights, best
validation state, AdamW moments, step counts and CPU random state. The
snapshot is bound to the input tensors, seed, window, software fingerprints
and epoch count. It is removed once the final fit passes verification. The
scorer accepts completed fits only. CI uses generated trials to interrupt
training after two epochs, reject the wrong window and compare the final
weights, selected epoch and validation loss with uninterrupted training.

## Inspecting the final report in the workspace

Use **Research laboratories → Study inventory → Inspect a held-out evaluation** for the JSON emitted by the offline scorer. The file limit is 64 KiB. The reader recognizes the frozen CPU implementation and the reviewed scoring files. It requires the completed PyTorch validation replay, 50 starts in each window, 10 five-fold estimates per window and the following evaluation cohorts.

| Cohort | Participants | Trials |
| --- | ---: | ---: |
| PhysioNet holdout | 43 | 1,918 |
| Graz | 9 | 2,346 |
| Cho | 50 | 9,676 |

For each cohort the reader checks the two reference class counts, the spatial confusion matrix, the participant-mean spatial score and the counts of people above, below or tied at chance. It compares reported changes against differences of participant means. It does not infer those means from pooled counts. Bootstrap interval endpoints are screened for order and range. They cannot be independently reproduced from this aggregate report. In particular, ordering the source people by split hash changes the mapping from resampled indices to people.

File hashes for the two external JSON references are operator-supplied identifiers. The browser checks their format and that the identifiers differ. They are not proof of origin. Script fingerprints are pinned and covered by a test against repository bytes. Verify the source checkout, training data, model states and reference files independently before relying on any reported score.

Export inspection writes a reduced report with a different schema. It excludes operator text, individual epochs and individual starts. Clearing or leaving the view drops the in-memory comparison. The inspector never writes to a project or enables held-out scoring. Tests use conventional model summaries as structural fixtures. The [published evaluation](EEG-ENCODER-RESULTS.md) appears above the inspector and passes through the same checks.

## Private recovery inventory

After staging the training cache, stop writers and run the following
before and after each recovery block.

```sh
umask 077
python scripts/eeg_run_ledger.py "$P/enc-input.npz" "$P/enc"
```

The ledger takes the same exclusive directory lock as the training
runner. It checks the pinned training arrays, fold counters, tensor
identities and epoch snapshots. Two independent inventory passes must
match. Each of the 100 slots records its fold, window, seed, current
state, completed epochs and file digest when present. A completed fit
represents 40 training epochs even if an earlier epoch was selected.
An interrupted fit has no final validation status.

Each distinct inventory stays in the operator directory under a
content-derived filename. An identical rerun checks the existing bytes.
A conflicting file blocks publication. Preserve the ledger and cache
together on trusted storage. Neither belongs in source control or a
browser upload. Standard output contains aggregate counts and a ledger
digest only. Exit 2 means more fits are required, exit 1 means an audit
error, and exit 0 means all pairs are present. The separate validation
replays and scoring checks still apply.

## Secondary paired check before reading the new scores

For both pre-cue and spatial comparators, count the same trial as
correct for both, corrected by post-cue, lost by post-cue, or wrong for
both. These observed tables are distinct from bounds based on marginal
confusion counts. Pool the counts, but keep the original participant
and class weighting for the score changes. Do not infer the change from
the pooled net number alone. This descriptive check introduces no new
hypothesis tests or thresholds.

After the original scoring command, repeat the frozen evaluation.
The checker reconstructs the spatial calls, independently sums each
trial's 50 probabilities, checks all pooled confusion counts and
recomputes the paired changes and intervals using bootstrap frequency
weights. It requires the full original report to match before returning
any joint counts. The two runs share preprocessing and inference code.

```sh
python scripts/encoder_pairs.py "$P/phys" "$P/graz" "$P/cho" "$P/enc" "$P/enc-input.npz" "$P/graz.json" "$P/cho.json" "$P/encoder.json"
```
