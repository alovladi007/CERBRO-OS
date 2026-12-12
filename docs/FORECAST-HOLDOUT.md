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
