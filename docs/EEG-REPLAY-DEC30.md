# Local EEG replay on December 30, 2026

This check uses existing cohorts and the published analysis code. No new participants, model choices or study endpoints were added. Keep each acquisition, run directory, receipt and output on private storage outside source control and web roots.

## Source verification

The [cache inventory](EEG-CACHE-RECOVERY.md) verified all 327 original PhysioNet imagery EDFs against the pinned release index and all 18 Graz MAT files against the project's acquisition lock. No packed, missing or rejected inputs were counted. All 24 recordings from the archived pilot overlapped with this imagery set. They added zero files. Cho was omitted. The inventory with the optional pilot cross-check had SHA-256 `603f1cb14267e9593a8d079230e388e1d92fab8fd7cb5d7db769835c58c89ed1` including the final newline.

In **Research laboratories → Study inventory → Review a restored cache**, the earlier pilot-only report and this report showed a change of +303 verified imagery files. A local Chromium run checked both counts and cleared both selections at 1,440 and 390 pixels. The browser saw only the two aggregate inventories. The file checks ran separately.

## Independent calculations for motor imagery

Starting from the same recordings, the Node and Python implementations reproduced the [paired comparison](IMAGERY-OVERLAP.md) for the 43 held-out participants. They agreed on the counts for timing, cue order and personalization. The 12 rate estimates and 24 interval endpoints from 10,000 participant resamples agreed within an absolute tolerance of 1e-12. Compare parsed values here, since the two languages format numbers differently.

For a repeat, use a fresh mode-0700 output directory, the pinned [numerical environment](../scripts/requirements-transfer.txt), and verified private inputs. Run from the repository root. Use a separate mode-0700 directory for each source. Stop any writers and disconnect the analysis host from external networks.

```sh
set -euC
umask 077
export OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1 OMP_NUM_THREADS=1
node scripts/replay_imagery.mjs "$PHYS" --uncertainty > "$OUT/imagery-node.json"
python -B scripts/imagery_uncertainty.py "$PHYS" --compare "$OUT/imagery-node.json" > "$OUT/imagery-python.json"
```

## Browser replay and durable local history

The [resting baseline](PHYSIONET-RESULTS.md) used a separate directory of 218 verified recordings from the same PhysioNet release. Its Python aggregate matched the published object exactly. The original screen still failed and the amended analysis remains exploratory.

In Chromium, both studies rejected incorrect inputs without recording a run. With the original files, the tests cancelled an analysis, retried, processed all 109 participants and saved one aggregate verification. A test observer hashed the worker reply before the view handled it. The saved full-result fingerprint matched. The tests separately calculated the input and summary fingerprints, checked every field of the saved record, reloaded the page and confirmed the same record with no files selected. Only local GET requests were allowed. The extended imagery check timed out once at 180 seconds during concurrent processing. It passed separately with the same limit. The resting test also passed.

The following optional runs require the [Chromium test environment](BROWSER-QUALIFICATION.md). Supply a separate private directory for each set of original EDFs and its release index. Run these one at a time. An ordinary browser qualification omits both recording paths.

```sh
IMAGERY_PRIVATE="$PHYS" python -B tests/motor-imagery-browser.py
EEGMMIDB_PRIVATE="$REST" python -B tests/physionet-browser.py
```

## Replaying the first transfer cohort

The [offline recheck](../scripts/eeg_transfer_recheck.py) verifies the six pinned analysis and manifest files and the numerical reader, audits both original caches, then runs the [frozen transfer analysis](EEG-TRANSFER-RESULTS.md#first-external-cohort), including all 10,000 refits. It requires identical canonical JSON bytes to the archived computation after removing the four known presentation fields from the published reference. On this run all 17,083 bytes matched SHA-256 `8ecb1ac40bb4ebd2a17dacf2350af485dd2d1b9edd40187d58c1d4e03f5f5db6`.

The second pass reloads the recordings. It reuses the original feature reader and compares classifier decisions with a separate ridge solve using singular value decomposition and, for spatial features, Cholesky whitening. Every decision agreed. The counts below overlap across models and calibration settings.

| Evaluation | Trials | Models | Matching decisions |
| --- | ---: | ---: | ---: |
| PhysioNet held out | 1,918 | 5 | 9,590 |
| Graz training day, transferred models | 1,163 | 5 | 5,815 |
| Graz evaluation day, transferred models | 1,183 | 5 | 5,915 |
| Graz evaluation day, personal calibration | 1,183 | 6 | 7,098 |

A final input and code check precedes output. Use Linux and CPython 3.12 with the above numerical environment and cryptography for the [cache reader](EEG-CACHE-RECOVERY.md#repeat-on-authorized-storage). Use original files and canonical absolute paths. The command does not fetch data. Exit 1 withholds the receipt.

```sh
python -I -B scripts/eeg_transfer_recheck.py "$PHYS" "$GRAZ" > "$OUT/transfer-recheck.json"
sha256sum "$OUT/transfer-recheck.json"
```

The receipt including its newline had SHA-256 `1710312bf9e6ca6a4975ac36e9b1b0f1a9749c05d7c52a4f6d404cba56f01327`. The 28,418 decisions describe repeated predictions on the original trials. The external group still consists of nine people. Prompt direction and instructed hand coincide. This check provides no new evidence about intent or transfer to a new device.

## Single-slot encoder recovery

We staged both windows from the original development recordings. The fixed array digest matched for 2,692 training trials from 60 people. Following the [restart procedure](EEG-RESTART-REHEARSAL.md#run-locally), we ran one pre-cue design slot continuously for 40 epochs and again in two processes with a pause after epoch 20. The first observed resumed epoch was 21.

Both paths selected the same epoch and agreed exactly on the validation loss bits, model-state digest and all 21 tensors. A separate verification-only process reproduced the comparison, including the PyTorch and NumPy inner-validation checks. No holdout data entered this rehearsal. This exercise covers one slot on one machine. It leaves the full encoder rebuild, external encoder scoring and replication by an independent operator separate.

## Recording credits

[Schalk G (2009), EEG Motor Movement/Imagery v1.0.0](https://doi.org/10.13026/C28G6P), PhysioNet, [ODC-By 1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). Credit Schalk et al. (2004), BCI2000, and Goldberger et al. (2000), PhysioNet. [BNCI 001-2014](https://bnci-horizon-2020.eu/database/data-sets), Brunner, Leeb, Müller-Putz, Schlögl and Pfurtscheller, Graz University of Technology, Institute for Knowledge Discovery, [CC BY-ND 4.0](https://creativecommons.org/licenses/by-nd/4.0/). See [Tangermann et al. (2012)](https://doi.org/10.3389/fnins.2012.00055). No recordings, derivatives of individual records or fitted weights are distributed here.
