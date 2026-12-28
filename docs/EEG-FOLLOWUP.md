# CEEG-FU1 · controlled EEG transfer diagnostics

This offline implementation adapts the December 24 follow-up kit (archive SHA-256
`9da8524f5e2afbf6685fe4be1b7559ae9e445b3766b775952d4cb3b8a92725f0`).
It adds an exploratory montage intervention for previously evaluated cohorts and
ties a fresh evaluation to the custodian's recorded seal digest. It contains no
recordings, trained weights, new human results or data acquisition code.
All comparisons are research analyses of directional cues. They cannot establish intent.

## Which run is eligible?

Use only the [December 24 aggregate](../web/lib/encoder-evaluation.mjs) from
[the original study](EEG-ENCODER-RESULTS.md). The December 23 workbench run
is a separate fit series. Never pool these runs or choose one based on
performance. The command verifies the original report bytes, 13 hashes from
its training and scoring manifests and four additional dependency hashes.
For each diagnostic it checks every one of the 100 numeric CPU checkpoints on
its original validation fold before opening held-out data. The 60 training
participants' 2,692 reconstructed paired windows, labels and assignments must
match the frozen training-cache hash. No target participant enters the spatial
fit, standardization or model selection.

Every source holdout, Graz and Cho run must separately reproduce the historical
participant count, trial count, pooled confusion matrix and mean person-balanced
accuracy (absolute difference below 1e-12) for the pre/post encoder and native
post spatial model. A mismatch prevents writing a new report. Aggregate agreement
alone cannot recover individual predictions or authenticate the original weights.
Operators should record failed checks privately and stop without changing thresholds.

## Comparisons

The [original readers](../scripts/eeg_encoder_score.py) preserve native selection,
flags, event mapping and trial order. All variants share the same retained
pre/post pairs. Trials cross participant boundaries only within inference batches
of 128, never in a convolution, filter or fitting split. Each encoder output is
the mean of the 50 corresponding fixed-fit probabilities thresholded at 0.5.
Report every arm, including worse outcomes.

| Diagnostic | Intervention on the original two-second post window | Limit |
| --- | --- | --- |
| Acquisition | Common-average RMS, fractions of native Hann power in 1–8, 8–30 and 30–75 Hz, pre-clip exceedance, pre/post separately | Per-person averages across trials, then equal weights across people. Dataset, equipment and task remain confounded. |
| Rate | Resample PhysioNet holdout 160→250→160 and 160→512→160 Hz | Numerical resampling stress only. |
| Spectrum | Fourth-order zero-phase Butterworth 8–30 Hz or 35 Hz low pass at 160 Hz | Filtering within a short window creates edge effects. |
| Reference and gain | Remove common-average reference, use channel-wise RMS or disable clipping, one change at a time | Original reference cannot be recovered. Assess Cho gain and amplitude eligibility separately with `cho-qc`. |
| Cue timing | Align the shared +1 to +2.75 s interval with a 40-sample zero prefix before normalization. Separately reverse the post window. | Truncation and padding change the waveform. Neither comparison isolates a visual response. |
| Montage (exploratory extension) | Replace FC and CP sensors with the mean of the three same-side central channels before normalization | Removes their distinct signal while preserving ten inputs. This is a sensitivity test, not equipment calibration. |

Keep the native pre/post spatial comparator. For the band, overlap and montage
arms, refit the same three-band CSP and ridge method on correspondingly
transformed **source training** windows only. The encoder remains fixed.
The report gives balanced accuracy per participant averaged equally, pooled
confusion, paired changes and conditional 95% percentile intervals with 10,000
whole-participant draws (seed 742). Values are proportions. These intervals
exclude refitting variation and do not adjust for multiple comparisons.
Only nine people contribute to the Graz interval.

## Local operation

Use an approved, offline operator environment and the [original input
instructions](EEG-ENCODER-PROTOCOL.md). Keep all private directories mode 0700
outside this checkout. Use [pinned dependencies](../scripts/requirements-transfer.txt)
and PyTorch 2.8.0 CPU. The December 24 run reported Python 3.13, whereas the
reference environment uses Python 3.12. Preserve the environment with each run.
The following smoke checks need no private files.

```sh
python scripts/eeg_followup.py verify
python -m unittest discover -s tests -p test_eeg_followup.py -v
```

For a reviewed local dataset, set `P` to the existing private input directory.
Use a new report folder. These Bash commands perform CPU inference and spatial
fitting. They do not train a neural network, download data or contact a cloud.

```bash
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
OUT="${P:?Set P to private study storage}/followup"
mkdir -m 700 "$OUT"
run=(python -B scripts/eeg_followup.py)
common=(--checkpoints "$P/enc" --training-cache "$P/enc-input.npz")
"${run[@]}" cho-qc --target "$P/cho" --output "$OUT/cho-qc.json"
"${run[@]}" diagnose "${common[@]}" --phys "$P/phys" --cohort source --output "$OUT/source.json"
for cohort in graz cho; do
    "${run[@]}" diagnose "${common[@]}" --phys "$P/phys" --cohort "$cohort" \
        --target "$P/$cohort" --output "$OUT/$cohort.json"
done
```

The Cho sensitivity audit only counts exclusions under flags alone, gain 1 and
gain 32. It requires agreement with the [prior review](CHO-GAIN-AMENDMENT.md).
Do not select an amplitude correction by comparing decoder scores.

## Fresh evaluation and custody

[Lee et al. OpenBMI](https://doi.org/10.5524/100542) is a **candidate** only.
Check the release-specific terms, permitted analysis and distribution, possible
overlap and previous outcome exposure before signing off. A custodian must
confirm that neither these outcomes nor these participants informed tuning.
Check the [source study](https://doi.org/10.1093/gigascience/giz002), raw
calibration, channel order, event clock, indexing and class mapping in a
schema-only review first. The reader has generated-fixture coverage. Real-file
compatibility has not been demonstrated. Record and review any schema amendment
before accessing scores.

The seal requires 108 unique files across 54 people and two sessions, plus all
three diagnostic reports with the same code, training cache and checkpoint
hashes. Seal creation hashes bytes without parsing labels. Record the printed
SHA-256 with an independent custodian before scoring. Use the custodian's value
as `APPROVED_DIGEST`. The attestations below represent explicit human decisions.
Do not issue them on the basis of this document.

```bash
inputs=("${common[@]}" --target "$P/openbmi" --diagnostics "$OUT/source.json" "$OUT/graz.json" "$OUT/cho.json")
"${run[@]}" seal-fresh "${inputs[@]}" --attest-unseen --attest-terms-reviewed --output "$OUT/lock.json"
# Separate step after external custody and approval.
"${run[@]}" fresh "${inputs[@]}" --phys "$P/phys" --lock "$OUT/lock.json" \
    --seal-sha256 "${APPROVED_DIGEST:?Use the independently recorded digest}" --output "$OUT/fresh.json"
```

The scoring command first rechecks the diagnostic hashes, validation replay,
training inputs and complete file inventory. It creates an exclusive digest-keyed
receipt before reading any target arrays. An interruption consumes this seal.
Moving or deleting receipts can bypass local custody. Hashes cannot attest
authorization, blinding or originality. Preserve failed attempts and all reports
outside the public app and repository.

Only `EEG_MI_train` offline blocks enter evaluation. Require 62 distinct EEG
names, the ten shared channels, 1,000 Hz, explicit left=2 and right=1 coding,
100 cues (50 per side) at least seven seconds apart and finite microvolt windows
at −2.25 to −0.25 s and +0.75 to +2.75 s. Retain local contrasts of 1–300 µV.
Require 20 trials per side in each session, both sessions for each included
person, at least 30 retained participants and full accounting of 10,800 cues.

The primary endpoint is `encoder_post-minus-spatial`. A positive lower interval
bound supports an advantage under this design. Pre/post and the prespecified
8–30 Hz arm with its matched spatial fit are secondary. No fresh-cohort model
selection. For causal follow-up, independently counterbalance instructed hand,
cue direction, passive viewing and device within people, with EOG/EMG recorded
as separate nuisance measures. This requires separate review and authorization.
