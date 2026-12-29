# Distinguishing shared waveforms from a wiring change

## Question

Can a relative error margin and agreement across time recover more known swaps than the frozen absolute correlation margin, without adding false assignments in controls? This is a prospective choice of scoring rule for a retrospective engineering experiment. We already know the original results from runs 04 and 12. The same 109 people supply the new recordings. The data have been used for other research. No motor labels, decoder predictions or trained weights enter this analysis.

Freeze this document on the integration branch before executing either algorithm on the selected test windows. Preserve the [original study](EEG-RELIABILITY-PLAN.md) and both failures and successes. Do not change any existing default or apply a proposed mapping to stored data.

## Inputs and conditions

Use the [PhysioNet EEGMMIDB 1.0.0](https://doi.org/10.13026/C28G6P) release and the verified index from the earlier study. Require all 109 participants, original rates and continuous declared clocks. Verify every source against the manifest. The primary comparison uses previously unscored **routing** windows from run 08, unilateral imagery. Repeat on run 03, unilateral movement. Use run 02 as the same-person nonconcurrent negative control at the same native rate. Fail if the inventory or time base does not match. A separate same-person repetition cannot establish generalization to a new device.

Take the original 10 channels in the original order, from 20 through 36 seconds with the upper endpoint excluded. Use the preceding second to delay FC3 without wrapping. Reproduce the original C3/C4 swap, five-sample FC3 delay, channel-wise gain and offset and noise. Use NumPy 2.3.5 default_rng seeded by the complete EDF SHA-256 interpreted as a hexadecimal integer. Generate one array of standard normal noise for each condition in the following order. Multiply it by 1 µV unless a different level is stated.

1. Swap and delay.
2. Synchronized no-fault control.
3. Same swap and delay with 5 µV noise.
4. Run 02 rather than synchronous source signals in all ten candidate channels.
5. Substitute the wrong time series from run 02 for the candidate C3 channel only, leaving the other nine channels synchronous.
6. Replace C3 with a second copy of the synchronous C4 input before gains and noise.

For a separate noiseless ambiguity check, make C3 identical to C4 on both sides before scoring. Flat and completely duplicated signals must also produce abstentions in analytic tests. Do not merge controls with genuine observations or add these counts to the source inventory.

## Fixed methods

The original algorithm takes the best Pearson correlation of first differences with a reference channel over integer lags −8 through +8, trimming eight derivative samples at each end. It requires a correlation of at least 0.80 and a margin of at least 0.05 over the next candidate. Conflicting claims on a source are withdrawn.

The alternative keeps the same comparison grid and minimum correlation. Define residual fraction as one minus squared positive correlation, with correlations clamped to [0,1] for this calculation. Require the runner-up's residual minus the best residual to be **at least 20% of the runner-up residual**. Require a runner-up residual above 10⁻¹². Split the original sample window into four contiguous equal parts, recompute first differences and trim within each part. At least three parts must have the same unique winning source and lag, with positive correlation and margin greater than 10⁻¹². Reject conflicting source claims exactly as in the original. No fitting, tuning or nearest-channel imputation.

## Endpoints and safeguards

The primary per-person outcome is exact recovery of **both** swapped channels at lag zero in run 08 under the first condition. Report both methods, both discordant counts, and the change in percentage points with the 2.5th and 97.5th percentiles of 10,000 whole-person bootstrap samples using default_rng seed 87021. Generate the indices once for all endpoints. Tabulate entire-map accuracy, delay detection, any unresolved channel and any accepted wrong source or lag. Show the repeat and increased-noise results separately. No selective removal of abstentions.

Count synchronized control windows with a false assignment and windows with any abstention. Count any assigned channel on a nonconcurrent window, any assignment of the single substituted channel and any claim on either duplicate in the duplicated-C4 scenario. Report fully recovered unaffected channels separately. Distinguish failure to detect a swap, abstention and confident misassignment. Never treat abstention as a correct mapping.

Require a positive lower limit on the primary difference, a positive point difference in run 03, no additional erroneous assignments in either ordinary fault condition, and **zero** false assignments by the proposed method in all negative controls in both runs to pass this engineering screen. Also require agreement on every assignment or abstention between Python and an independently written JavaScript implementation. Report failures without changing cutoffs. Report the exact one-sided 95% upper limit for a zero count within one run as 1 − 0.05^(1/109), explicitly conditional on independent people. Two runs of one person do not double the independent sample size.

Keep participant rows, recordings and random arrays outside Git. Publish only aggregate counts, intervals, provenance and reproducible tools. Even a pass supports a research comparison on constructed errors only. Physical qualification requires distinct equipment and repeated measured sessions.

Uses information from Schalk G (2009), EEG Motor Movement/Imagery Dataset, PhysioNet, ODC-By 1.0.
