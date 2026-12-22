# Frozen forecast evaluation protocol

Before evaluating any held-out signal, fix the following comparison against
commit 557e64ec55821162b21f4e2b3ca5ed1b7084b075. The SHA-256 of the JSON model
report is 8924ff64326df9bdca3aeacb5147e9d3e6265709ed6450c6935c583a5bbdc4ee.

Use the mouse subset of [DANDI 001261](https://doi.org/10.48324/dandi.001261/0.250917.2023)
(CC0, version 0.250917.2023). Its investigators and several subject identifiers
overlap with 001544. This is a study holdout with shared investigators, not an
independent laboratory replication. Reject non-mouse assets before downloading
recordings. Exclude every ID found in either development release, using the union
of IDs across files. Refuse identical payload or trace hashes shared with training.
Use all remaining mouse subjects and eligible recordings within the release.
Keep all sweeps from each mouse together. Report excluded files and sweeps.

Evaluate both frozen fits without refitting, calibration or parameter selection.
Include finite variable CurrentClampSeries voltage sweeps with at least 60 bins
at 10 kHz, averaging adjacent samples at 20 kHz as in v2. Reject other rates.
Allow trailing NaN padding only. Use 40-bin history, stride five, and both the
0.5 and 2 ms horizons. Compute mean squared error divided by sweep variance,
averaged over sweeps within mouse, then equally over mice, then take the square
root. Report percentage reduction relative to persistence, count of groups
improved, and paired subject bootstrap intervals (10,000 draws, seed 20261212).
Report both horizons and models regardless of performance. No clinical claim.

## Integrity clarification before obtaining scores

The first pass aborted at the duplicate check. A hash inventory found 15 repeated
sweeps across two assets for one held-out mouse, and no training-set matches.
Count each identical trace within one held-out ID only once, retaining the first
in ascending asset UUID order. Refuse any duplicates across subjects or with
training. Report the number omitted. The metrics and coefficients stay fixed.

## Reproduction and results

The protocol commit is 5b5baccab82d9f6341b4bd11747113e139b73ea9. The duplicate
clarification is 6cc6748eb5e7e374ae33c8eb50acf5f970123352. Both preceded scores.
Use the pinned Python dependencies and two original releases from
[MOUSE-FORECAST.md](MOUSE-FORECAST.md). Reserve another 1 GiB outside Git.
Acquisition rechecks DANDI metadata, permissions, file membership, mouse IDs,
lengths and hashes. Scoring works offline and cross-checks every sweep by
explicit prediction. It never fits a model.

```sh
python scripts/forecast_holdout.py fetch /tmp/cerbro-public-mouse /tmp/cerbro-holdout
OPENBLAS_NUM_THREADS=1 python scripts/forecast_holdout.py score /tmp/cerbro-public-mouse /tmp/cerbro-holdout > /tmp/holdout.mjs
cmp /tmp/holdout.mjs web/lib/mouse-holdout.mjs
```

As in the development workflow, numerical libraries can differ in their last digits.
The [third release](https://dandiarchive.org/dandiset/001261/0.250917.2023)
by Desai, Luo and colleagues includes 152 files. Screening removed 58 macaque
files and 13 files from six mouse IDs in the training releases. Of 81 downloaded
files, 80 contributed unique sweeps. After removing 15 duplicate sweeps the
evaluation used 1,422 sweeps and 59,151,000 samples. Its 11,814,558 overlapping
windows provide 21 subject groups for inference.

| Frozen fit | Horizon | Normalized RMSE | Last value | Error reduction (paired 95% interval) | Groups improved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original | 0.5 ms | 0.10164 | 0.14152 | 28.18% (25.89 to 29.61) | 21/21 |
| Original | 2 ms | 0.26376 | 0.29446 | 10.43% (8.53 to 11.81) | 20/21 |
| Pooled | 0.5 ms | 0.12128 | 0.14152 | 14.30% (12.61 to 15.37) | 20/21 |
| Pooled | 2 ms | 0.26634 | 0.29446 | 9.55% (7.51 to 11.04) | 20/21 |

The first fit previously performed poorly on 000292. These results establish
substantial variation by study. No cross-lab or clinical generalization follows.
Mouse ID and exact waveform checks cannot rule out renamed subjects or
transformed copies. Bootstrap intervals reflect variation among reported IDs
within one study and do not measure laboratory-to-laboratory uncertainty.
