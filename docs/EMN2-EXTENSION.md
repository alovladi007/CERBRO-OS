# EMN-2 exploratory extension

This design follows the [single-channel analysis](HUMAN-EEG-PROTOCOL.md).
The original score and paper results were known before this extension.
Freeze this file before computing the multichannel outcomes. Use only the
public CC0 Borealis EMN-2 V2 release. Keep all files outside the web root
and all identifiers and individual results out of Git.

1. Recompute Pz group × time interactions from the source CSV using pooled
   two-sample t squared on paired changes, with Welch sensitivity and Holm
   adjustment across theta, alpha, lower alpha, upper alpha, beta and low gamma.
   Compare to the authors' figures. Do not tune exclusions to match the paper.
2. Verify all 80 files and reconcile the two time points with the table.
   Analyze both sessions of unflagged people. Treat the first five columns as
   putative EEG in export order at 256 Hz. The text has no header. Retain
   positional labels. Never use auxiliary columns or assign scalp locations
   from the outcomes. Compare derived and deposited alpha descriptively.
3. Partition into nonoverlapping four-second windows. Reject any with nonfinite
   signals, flat channels or peak-to-peak range above 250 device units. Require
   at least 15 surviving windows per session. Use the median over windows of
   log power in 5–8, 8–10, 10–12, 12–30 and 30–51 Hz per channel (primary).
   Secondary models use log covariance with 5% isotropic shrinkage and a
   quality-only control with window count and rejection fraction. These methods
   differ from the authors' artifact subspace reconstruction.
4. Apply protocol 1 ridge and paired swaps separately to all three feature sets.
   Adjust the three p values with Holm. Report the original summary result
   unchanged. Do not designate a winning model after inspecting the scores.
5. For pairs with finite positive RMSSD and SDNN from the original workbook,
   compare the primary features, the two log heart-rate variability measures
   alone and their concatenation on exactly the same participants. Hold people
   out and adjust these three tests together. No questionnaire data as features.
   This is an exploratory timing test. The cardiac measures may be affected by
   breathing and order. No independent cohort, treatment or clinical claims.

## Sensitivity analysis after the initial run

Only eight people passed the five-channel window rule and the quality control
matched spectral accuracy. Keep those results. As a separate analysis, use
positions 2, 3 and 5 (one-based). This is a candidate alignment with AF7, AF8
and Pz motivated by the paper's exclusion of mastoid channels and the earlier
alpha check. Column identities remain uncertain. Apply the same limits to each
position independently. Report retention for all five positions. Require 15
usable windows at each of the three selected positions in both recordings.
Use median band power features per position and the window count and rejection
fraction controls. Score those two models as one Holm family, and repeat the
three matched cardiac comparisons as another. Use the original ridge and
participant-level swaps. This post hoc analysis cannot confirm the original
hypothesis. Never compare model accuracy across different samples as a gain.

## Larger paired comparison

After seeing that raw artifact screening left only six and eight matched
participants, also report a post hoc comparison using the original Pz
five-band summary features and the same two cardiac measures in every person
eligible under protocol 1 with both cardiac time points. Use the same three
models and Holm family as above. This analysis reuses the same cohort.
