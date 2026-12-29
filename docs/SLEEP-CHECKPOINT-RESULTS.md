# Reloading the Sleep Telemetry classifier

**All 39,835 stage decisions were identical after reload.** Both numerical solutions and a separate scalar implementation chose the same stage on every retained 30-second epoch. The classifier agreed with the historical technician rating on **30,185 epochs (75.78%)**. The same 9,650 disagreements remained after reload.

This [prespecified engineering check](https://github.com/alovladi007/CERBRO-OS/blob/69932cc724fe6a50cc0c87cbe92729b919f8ec5b/docs/SLEEP-CHECKPOINT-PLAN.md) reused the [published transfer](SLEEP-TELEMETRY-PLAN.md). The earlier outcomes were known. The check addresses whether a model can be saved and read by separate inference code without changing the decisions. It supplies no new estimate of generalization or clinical performance.

## What matched?

| Check | Result |
| --- | --- |
| Normal equations and augmented QR, both before and after reload | 39,835 identical decisions out of 39,835 |
| Coefficients from both solutions | All 370 binary64 values preserved bit for bit |
| Same matrix calculation before and after reload | Identical score bytes for each solution |
| Largest score spread across solvers and implementations | 2.2681856393091948 × 10⁻¹³ over 199,175 score positions, below the 10⁻⁸ absolute limit |
| Two independently created temporary checkpoints | Same 3,000-byte format and SHA-256 fingerprint |

The independent scorer computed five values per epoch. Each score position counted once across implementations. The test required **exact class agreement** even if the score difference was below the numerical tolerance. The scalar and matrix paths can accumulate floating-point products in different orders. Raw linear scores are not probabilities.

| Comparison with historical ratings | Epochs | Same stage | Different stage | Pooled agreement |
| --- | ---: | ---: | ---: | ---: |
| All retained epochs | 39,835 | 30,185 | 9,650 | 75.78% |
| Sleep with 30-minute wake margins | 39,741 | 30,094 | 9,647 | 75.73% |

All 25 reference-by-prediction cells per window matched the earlier combined EEG and horizontal EOG results. The correct and incorrect totals for each reference stage also agreed with the published paired table. We did not refit the EEG-only model or recalculate the paired improvement. The second window uses the first and last rated sleep epochs and reuses a subset of the same decisions. It cannot be defined without the reference labels. The two rows must never be added. This complete comparison on fixed inputs requires no sampling interval.

## Scope of the replay

The development cache supplied 408,916 ordered epochs from 153 Sleep Cassette nights in 78 people. The original feature digest, five fold sizes and stage support were checked before the combined linear fit across all five folds. No target epoch entered fitting. The check relied on previously verified Cassette features and the original independent reader audit. It did not reread Cassette waveforms.

All 44 Sleep Telemetry nights contributed, two per person for 22 people. Each target signal and annotation file was checked against the original index. Of 45,446 complete epochs, 2,672 lacked a rating, 83 were marked movement and 2,856 failed the amplitude screen. The remaining 39,835 entered the replay. Another 430 seconds fell outside complete epochs. The original eligibility mask depends on annotations.

The release index contained 197 distinct recording digests and 197 distinct annotation digests, with all 394 distinct across both sets. Identical indexed bytes were absent. The two studies use separate participant codes. Re-encoded or overlapping signals and returning individuals cannot be ruled out. The check cannot establish what another model saw during training or authenticate a model’s author. No treatment contrast or individual assessment was made.

## Reproduce and inspect

The [operator](https://github.com/alovladi007/CERBRO-OS/blob/a8285daa2be586f429704a48f35ba5c1be03ae0f/scripts/sleep_checkpoint.py) wrote the two coefficient blocks once to an anonymous, unlinked temporary file. A [standard-library reader and scorer](https://github.com/alovladi007/CERBRO-OS/blob/a8285daa2be586f429704a48f35ba5c1be03ae0f/scripts/sleep_checkpoint_scalar.py) verified the bytes after closing the writer and used only the 36 input features and decoded coefficients. It summed scalar products and the intercept with `math.fsum`, resolving ties by the first maximum. The file was closed after reload. No checkpoint, fitted weights, row data or individual decisions are distributed.

Both fresh serial processes returned code zero and produced the same [aggregate receipt](SLEEP-CHECKPOINT-RESULTS.json), including its final newline. Peak resident memory stayed below the 262,144 KiB ceiling in each process.

| Process | Elapsed seconds | CPU seconds | Peak KiB |
| --- | ---: | ---: | ---: |
| 1 | 50.19 | 48.27 | 246,724 |
| 2 | 39.75 | 37.96 | 253,884 |

- The **aggregate JSON** has 3,163 bytes and SHA-256 `51f1213bc13dc354c764b1f7ee0b16a3962c7e6aa58a35f0bea838e26f6b5256`.
- The **private checkpoint** had SHA-256 `5ef4f420f46ab58da51dd441dda4e34422a3a91d599e8238600d3e8d46800e82`. This separate value identifies the fitted file in this runtime. It cannot reconstruct the model or demonstrate portability across other software or hardware.

Use the [generated controls](../tests/test_sleep_checkpoint.py) without recordings. Authorized operators with existing private inputs can follow the two-process instructions in the [local script](../scripts/sleep_checkpoint.py). Use Linux CPython 3.12, NumPy 2.3.5, SciPy 1.17.0 and one numerical thread. Supply separate canonical private directories for Cassette, Telemetry and temporary storage. Keep output files private and use fresh names. Verify both exit codes and compare the two unmodified files before comparing with the public receipt.

Open **Research laboratories → Explore sleep validation** and find the checkpoint comparison under Sleep Telemetry. Switch window or reference stage to inspect the fixed counts. The local file check compares exact aggregate JSON bytes. Saving with different whitespace can change the fingerprint. The browser has no fitted weights and cannot replay private rows.

Derived using information from Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, [DOI 10.13026/C2X676](https://doi.org/10.13026/C2X676), [ODC Attribution 1.0](https://physionet.org/content/sleep-edfx/view-license/1.0.0/). This follow-up measures agreement across classifier implementations on existing research data.
