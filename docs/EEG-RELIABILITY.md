# EEG routing and timing replay

**The detector missed more than half the injected swaps in each run.** It often found the five-sample delay, but it frequently could not resolve all ten channels. The experiment used real PhysioNet waveforms with controlled software perturbations. No hardware fault or performance guarantee follows from these tests.

## Verified coverage

The [study plan](EEG-RELIABILITY-PLAN.md) sets out two scopes. This report covers the complete unilateral imagery subset, runs 04, 08 and 12 for each of 109 people. The larger 14-run acquisition was incomplete when the report was prepared. Earlier work counts the [whole release](CROSS-TASK-RESULTS.md) and includes these same recordings. Never add the two counts together.

* The 327 unique EDFs contained 833,940,288 bytes. The release manifest matched its pinned SHA-256 and each file matched its own digest. Interrupted HTTP responses were retried, with exact range checks on resumed transfers.
* The custom reader decoded 410,996,736 scalar EEG samples from 64 channels. MNE 1.10.2 independently matched every calibrated sample within 1e−8 µV, all channel labels and the native rates. Annotation bytes, repeated reads, injected faults and control copies contributed zero to the sample count.
* There were 39,246 seconds in 318 files at 160 Hz and 1,113 seconds in nine files at 128 Hz. No record-clock discontinuities were observed. A continuous declared clock cannot verify absolute timing against an external instrument.
* Across 2,582,976 one-second channel segments, 388,758 exceeded a raw peak-to-peak range of 300 µV. Of 40,359 recording seconds, 21,830 had at least one such excursion. No constant channel seconds, endpoint hits or out-of-range samples were found. Raw excursions alone do not establish clipping, artifacts or physiology. No recordings were excluded based on these flags.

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
