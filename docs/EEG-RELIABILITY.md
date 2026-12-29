# EEG routing and timing replay

**The detector missed more than half the injected swaps in each run.** It often found the five-sample delay, but it frequently could not resolve all ten channels. The experiment used real PhysioNet waveforms with controlled software perturbations. No hardware fault or performance guarantee follows from these tests.

## Verified coverage

The [study plan](EEG-RELIABILITY-PLAN.md) defined a full release and a nested unilateral imagery subset. We completed the primary analysis on December 29, 2026. It includes all 14 recordings per person in 109 participants. The subset and the earlier [motor study](CROSS-TASK-RESULTS.md) reuse the same sources. Never add their counts together.

The pinned manifest and all 1,526 unique EDF digests matched. The input comprised 3,613,708,800 bytes and **1,780,056,064 scalar EEG samples**. Two parsers agreed on the channel labels, native rates and every calibrated measurement within 10⁻⁸ µV. We counted none of the annotation bytes, control copies, replay windows or repeated reads as extra observations.

| Recording group | Files | Seconds | EEG measurements | Channel-seconds above 300 µV | Seconds flagged | Time flagged |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Resting baseline | 218 | 13,293 | 136,120,320 | 104,798 | 7,189 | 54.081% |
| Left or right movement | 327 | 40,423 | 411,652,096 | 426,689 | 22,823 | 56.460% |
| Left or right imagery | 327 | 40,359 | 410,996,736 | 388,758 | 21,830 | 54.090% |
| Both fists or feet movement | 327 | 40,277 | 410,157,056 | 492,902 | 23,436 | 58.187% |
| Both fists or feet imagery | 327 | 40,372 | 411,129,856 | 397,973 | 22,014 | 54.528% |
| **All runs** | **1,526** | **174,724** | **1,780,056,064** | **1,811,120** | **97,292** | **55.683%** |

Of the 174,724 recording seconds, 170,272 came from 1,490 files at 160 Hz and 4,452 from 36 files at 128 Hz. The one-second peak-to-peak amplitude screen covers 11,182,336 channel-seconds. A flagged recording second counts once even when multiple channels cross the threshold. The percentages pool seconds, so participants with longer recordings contribute more time. This descriptive screen does not establish an artifact, clipping or a physiological difference between tasks. We excluded no data on the basis of these flags.

No clock discontinuities, flat channel-seconds, digital endpoint hits or out-of-range samples were found. Internal clocks do not establish agreement with an external instrument. The [original subset](../web/lib/eeg-reliability-imagery.mjs) reproduced byte for byte, including 833,940,288 EDF bytes and the entire routing comparison. The additional 1,199 files expand signal coverage only. The fault experiment still uses just the two prespecified runs.

### Verification record

The [streaming procedure](EEG-STREAM.md) reused 860 local EDFs and analyzed 666 verified transfers from memory. A separate process authenticated the saved counters, rechecked retained inputs and rebuilt both reports. The [aggregate audit](EEG-RELIABILITY-AUDIT.json) matched the initial report and verification output. This checks recovery of the computation. A new signal-level replication must retrieve missing source files again.

The [full evidence module](../web/lib/eeg-reliability-evidence.mjs) has SHA-256 `89dfb4a8bf64ee291c64ec5f689ceefb8ab7f86b7dbddd68f253b4f477070d21`. The smaller evidence module retains SHA-256 `6c128b89a7e377498169936e8c23447d420be7af119ed6bb548d257e4f55670a`. Team workers offer separate methods for the full release and the imagery subset. Both require complete local input for the selected scope.

## What the detector recovered

For each of two distinct recordings from the same people, the comparison uses a 16-second interval and a synchronized reference. Gain, offset and noise affect both candidate conditions. Only the fault condition swaps C3 and C4 and delays FC3 by five samples. Five samples correspond to 31.25 ms at 160 Hz and 39.0625 ms at 128 Hz. The matching algorithm searches integer lags from −8 to +8 and rejects weak, ambiguous or conflicting assignments.

| Result | Run 04 | Run 12 |
|---|---:|---:|
| Swaps detected / injected | 49 / 109 | 49 / 109 |
| Swaps missed | 60 | 60 |
| Delays detected / injected | 91 / 109 | 90 / 109 |
| Delays missed | 18 | 19 |
| All ten assignments recovered | 48 / 109 | 45 / 109 |
| Fault windows with an unresolved channel | 61 / 109 | 64 / 109 |
| Control windows raising a false alarm | 0 / 109 | 0 / 109 |
| Control windows with an unresolved channel | 63 / 109 | 65 / 109 |
| Raw → aligned mean RMSE, µV | 19.518 → 2.216 | 21.967 → 2.265 |
| Windows contributing to both RMSE means | 48 | 45 |

The low false-alarm counts must be read alongside the large numbers of abstentions. A window with an unresolved channel is unsuitable for automatic realignment. Errors were compared on the same trimmed interval only when the entire mapping was resolved. The error reduction therefore describes an easier subset. It cannot be extrapolated to all participants, other recording systems or spontaneous device failures.

The [JavaScript implementation](../web/lib/eeg-routing.mjs) and Python matcher agreed on all 4,360 assignments or abstentions across 218 recordings and 436 candidate windows. In the 183 fully resolved windows, both raw and aligned error estimates agreed to 1e−8 µV. The implementations used the same source recordings and noise rule. This check verifies computation within one cohort. An independently acquired instrument pair and independent engineering review remain outstanding.

## Reproduce the audit

Use Python 3.12 and the [reference environment](../scripts/requirements-transfer.txt). Put data on a private research volume outside the checkout, browser, shared folders and web roots. Review [the dataset terms](https://physionet.org/content/eegmmidb/view-license/1.0.0/) first. The imagery cache is about 834 MB and a full cache is about 3.61 GB. Existing verified files are reused. Analysis reads one EDF at a time. No account or secret is needed.

```sh
umask 077
export EEG_PRIVATE="$HOME/cerbro-reliability"
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
mkdir -p "$EEG_PRIVATE"
python scripts/eeg_reliability.py "$EEG_PRIVATE" --scope imagery --fetch --workers 2 --check-mne --module > "$EEG_PRIVATE/imagery.mjs"
python scripts/verify_eeg_routing.py "$EEG_PRIVATE"
```

Run the same command without `--fetch` for an offline analysis. To obtain the other eleven runs per person and repeat the quality analysis of all five recording groups, change `--scope imagery` to `--scope all` and select a new output path. The full report includes the imagery subset once. The fault replay always uses runs 04 and 12. Keep different scopes separate. For a JSON report, omit `--module`. Compare the output to the bundled module only after matching the scope and software versions. Inspect every discrepancy before releasing an update.

The [range reader](../scripts/physionet_ranges.py) verifies each resumed HTTP range against the original expected length and accepts only complete objects matching the release digest. It stops on an inconsistent response, exhausted retries or changed bytes. The cache preserves existing recordings and checks their digests before use. A failed fetch or audit produces no valid report. Check the exit status before consuming redirected output. Never run a downloaded report as code. The independent routing check sends only private in-memory windows through a local Node subprocess. It requires Node 20 or newer.

The [published plan](https://github.com/alovladi007/CERBRO-OS/commit/cdc3da6a38cccd5ef232b1c7391f41603b5a4868) has the same file contents as the local plan used to start the study. Both have Git blob `c637cad51443bc60b3390e0ab7f772d435c094f8`. The report identifies the published version. Only aggregate data are included in [the evidence module](../web/lib/eeg-reliability-evidence.mjs).

## Source credit

Uses information from Gerwin Schalk (2009), [EEG Motor Movement/Imagery Dataset v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). See Schalk et al. (2004), [BCI2000](https://pubmed.ncbi.nlm.nih.gov/15188875/), IEEE Transactions on Biomedical Engineering 51, 1034–1043, and Pollard et al. (2026), [PhysioNet as a global platform for biomedical research](https://doi.org/10.1038/s44360-026-00096-z). This independent analysis implies no endorsement.
