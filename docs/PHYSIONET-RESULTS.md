# Human EEG benchmark on public PhysioNet recordings

**Exploratory result.** The model classified 33 of 44 recordings correctly in 22 people excluded from model fitting. The original analysis stopped because too few participants met the prespecified quality rule. A subsequent analysis used a reference and filter chosen after looking at signal quality across the full cohort. These scores need replication with preprocessing fixed on a different cohort.

Open **Research laboratories → Open EEG benchmark** at `/app/#research-labs/physionet`. Switch between the full posterior spectrum and alpha detail, compare the three confusion matrices, export aggregate evidence, or reproduce predictions locally.

## Source and scope

Uses information from [Gerwin Schalk, EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet (2009)](https://doi.org/10.13026/C28G6P), made available under the [Open Data Commons Attribution License v1.0](https://physionet.org/content/eegmmidb/view-license/1.0.0/). The license requires attribution. This is an independent analysis of baseline runs. The source is open access. No restricted, credentialed or OpenNeuro study is covered by this decision.

- Schalk et al. (2004). [BCI2000](https://pubmed.ncbi.nlm.nih.gov/15188875/). IEEE Transactions on Biomedical Engineering 51, 1034–1043.
- Goldberger et al. (2000). [PhysioBank, PhysioToolkit, and PhysioNet](https://doi.org/10.1161/01.CIR.101.23.e215). Circulation 101, e215–e220.
- [PhysioNet release](https://physionet.org/content/eegmmidb/1.0.0/) and [MNE EEGBCI run mapping](https://mne.tools/stable/generated/mne.datasets.eegbci.load_data.html). R01 is eyes open and R02 eyes closed. No motor or imagery runs enter this analysis.

## What happened

1. The downloader retrieved 218 EDF+ recordings for 109 participants, 278,050,848 bytes in total. Every file matched the release checksum index. All 218 contained 60 seconds of signal at 160 Hz. The main analysis uses the first 60 seconds of each. The [original protocol](PHYSIONET-PROTOCOL.md) was committed at `9c6fa99b983b39a235e2def98f8a9ddf047352ee` before scoring.
2. The original amplitude screen retained only 17 of 64 training and 8 of 45 test participants. Minimums were 30 and 20. No original model was fitted. A pooled input audit examined slow components and retention for several preprocessing options.
3. The [exploratory amendment](PHYSIONET-AMENDMENT.md) was committed at `b7d22bb1ba891721f170b08c6431da7d0869188d` before the follow-up fit. All 64 channels contribute to the common average. The four posterior signals are filtered at 1–40 Hz, screened and scored. The original split, quality thresholds and ridge penalty were retained. Fifty-four pairs failed the amended screen. The remaining 33 training and 22 held-out people contributed 3,224 eligible two-second windows from 110 runs. There is one feature vector per run. All holdout outcomes are conditional on this sample.
4. Independent implementations using MNE/SciPy and the browser's EDF reader, FIR filter, FFT and Cholesky solver agreed on cohort counts, test spectra within tolerance, confusion matrices and per-person success counts. A separate scikit-learn 1.8.0 check with StandardScaler and Ridge(alpha=10, fit_intercept=False, solver="svd") matched all 44 decisions for each model. Repeating the Python run reproduced the complete aggregate JSON. Agreement verifies calculations within the same dataset.

| Model | Correct open | Correct closed | Balanced accuracy | Participant bootstrap 95% |
| --- | ---: | ---: | ---: | ---: |
| Three bands, four positions | 18/22 | 15/22 | 75.0% | 61.4–86.4% |
| Alpha only | 18/22 | 12/22 | 68.2% | 59.1–79.5% |
| Fraction of windows retained | 16/22 | 9/22 | 56.8% | 50.0–63.6% |

A constant label scores 50%. For the three-band fit, 12 people had both labels correct, nine had one correct and one had neither correct. The conditional two-sided paired swap p-value is 0.003418. The exchangeability assumption is questionable because everyone performed the open condition first. Neither this calculation nor resampling the 22 test pairs incorporates training variability or the choice of preprocessing. The observed differences between models do not establish superiority.

Mean posterior log alpha increased by 4.80 dB from open to closed, with a positive difference for all 22 held-out people. This within-person direction can be consistent even when absolute power varies enough across people to confuse a classifier. The displayed spectra use an equal-weight average of participant median densities and then convert to dB. The change statistic averages within-person log band-power differences. Run order, alertness, ocular activity, cohort selection and the shared reference limit interpretation. There is no independent-laboratory replication, diagnostic evaluation or clinical deployment.

## Repeat on a private research machine

Check source terms before acquiring data. Use a private, non-synced directory outside the application, repository and web roots. Python 3.12, MNE 1.10.2, NumPy 2.3.5 and SciPy 1.17.0 produced the bundled results. Only download needs network access. Keep the analysis environment and its temporary filesystem private.

```sh
umask 077
export EEGMMIDB_PRIVATE="$HOME/cerbro-eegmmidb-v1"
python scripts/physionet_fetch.py "$EEGMMIDB_PRIVATE"
OPENBLAS_NUM_THREADS=1 python scripts/physionet_baseline.py "$EEGMMIDB_PRIVATE" > "$HOME/cerbro-eegmmidb-aggregate.json"
```

The fetcher checks a pinned digest of the [release index](https://physionet.org/files/eegmmidb/1.0.0/SHA256SUMS.txt) and accepts only the release's exact PhysioNet or matching S3 object paths. Existing files are rechecked. An interrupted or changed file must be investigated before retrying. The Python reader uses a private temporary copy of each verified file. The aggregate includes code, version and protocol references. The browser ships only [aggregate data](../web/lib/eegmmidb-evidence.mjs).

For the independent browser pass, use `npm start` and visit `http://127.0.0.1:4700/app/#research-labs/physionet`. Select all 218 EDF files and SHA256SUMS.txt together. A local module worker verifies hashes and processes one recording at a time. Saving verification writes only checksums, method details and an aggregate outcome to project history. No file names, weights, waveforms or individual predictions are submitted. The browser compares the aggregates. Intervals and swap tests remain Python outputs.

Run `python tests/physionet-browser.py` with Playwright Chromium installed. With `EEGMMIDB_PRIVATE` set it exercises the full replay, cancellation, retry and local provenance. Without that variable it tests the evidence UI, export and invalid inputs. CI uses fixtures and aggregate checks only. To compare regenerated data with the shipped evidence:

```sh
node --input-type=module -e '
  import assert from "node:assert/strict";
  import {readFileSync} from "node:fs";
  import {evidence} from "./web/lib/eegmmidb-evidence.mjs";
  assert.deepEqual(JSON.parse(readFileSync(process.argv[1])), evidence);
' "$HOME/cerbro-eegmmidb-aggregate.json"
```

Exact equality assumes the same software and numerical environment. Investigate discrepancies before updating any reference values.
