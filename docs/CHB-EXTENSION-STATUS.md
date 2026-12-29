# CHB-MIT monitoring coverage on 29 December 2026

The held-out extension is **incomplete**. The table records the last offline receipt audit. It covers the same 15 people as the [original study](CHB-SIGNAL-RESULTS.md). All 15 have at least one verified recording and at least one outstanding recording. Do not add the person counts across columns.

| Quantity | Prespecified | Verified | Outstanding |
| --- | ---: | ---: | ---: |
| Eligible recordings | 473 | 213 | 260 |
| Recordings containing annotations | 92 | 88 | 4 |
| Recordings without annotated events | 381 | 125 | 256 |
| Annotated events | 128 | 114 | 14 |
| Seconds in source summaries | 2,083,599 | 1,035,683 | 1,047,916 |

The verified column includes the 30 prior evaluation recordings once. It excludes all 14 development recordings. The acquisition ledger accounts for 13,704,372,992 bytes of verified EDF input and 2,121,078,784 channel samples. These counts describe processed measurements. They do not imply that the files remain on disk. Summary seconds are distinct from observed EDF time and time eligible for scoring.

Two offline runs of the default [coverage export](../scripts/chb_extension_export.py) returned identical output with SHA-256 `7d0ffef9f4e5db3bd43d990cc8662321b34f311a4ab550aa02c415ae211e1863`, including its final newline. This hash identifies the summary above. It cannot establish the provenance of private receipts by itself. The [replay procedure](CHB-EXTENSION-RUN.md) verifies method, source, threshold and individual receipts before the export. Keep these receipts in the restricted workspace.

Acquisition stopped after two resource review blocks on shared storage, the second of which also cited memory pressure. A complete run requires an authorized host with enough headroom to process the outstanding recordings. Preserve the frozen ordering and detector, and verify existing receipts offline before resuming. Do not silently replace missing inputs.

The [prespecified analysis](CHB-EXTENSION-PLAN.md) requires all 92 positive recordings for the event endpoint, all 381 negative recordings for negative-file alarm burden, and all 473 for overall alarm burden. None of those conditions holds. No extension performance estimate is released. The earlier selected-sample rate is subject to [event enrichment](CHB-ENRICHMENT-RESULTS.md).

Source credit goes to J. Guttag (2010), [CHB-MIT Scalp EEG Database v1.0.0](https://doi.org/10.13026/C2K01R), PhysioNet, [ODC-By 1.0](https://physionet.org/content/chbmit/view-license/1.0.0/). See the [source references and conditions](CHB-EXTENSION-RUN.md). Research use only.
