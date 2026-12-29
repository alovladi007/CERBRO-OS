# IvyGAP analysis amendment after the whole-tumor validation stop

This amendment follows the [public stop](IVYGAP-AGREEMENT-STOP.md) under the unchanged [original protocol](IVYGAP-AGREEMENT-PLAN.md) at `f5d80446337e8d466f9af8196b93954700dc24af`. Source terms, attribution, privacy, hashes, original thresholds, primary question, case weighting and all estimators remain as specified there. This amendment is written after examining data consistency and before estimating effects. The stop records the known support and field relationships. No claim of a fully blinded data-quality decision.

## Narrow exception and exclusions

Permit a **region-specific** release for the four regions that passed the original checks. Enhancing tumor (ET) remains primary. Edema, nonenhancing tumor and tumor core remain descriptive. Reproduce the entire stop table exactly, including the two absent rows, three zero-Dice observations and all 29 WT failures. For WT require the observed diagnostic pattern at the original 0.0001 tolerance, including the failure of D = 2PS/(P+S), agreement between D and 2J/(1+J), agreement of |P−S|/(P+S) with half the absolute signed volume similarity, concordance of overlap with one minus false negative error and agreement of D with the harmonic mean of the two error complements. Stop on any change.

Withhold WT effects, rates and bounds and **all** ET versus WT comparisons. Return only failure counts and status for WT. No alternate field, population or contrast replaces the withheld estimates. Aggregate-only output from the original published table, without patient rows or labels.

## Additional independent verification

For every eligible non-WT entry, retain all original gates. Independently reconstruct loss as (1−J)/(1+J), minimum loss as |V|/2 from the reported signed volume similarity V, and residual as their difference. Compare all three with the original calculations within 0.0001. Also compute the harmonic mean and normalized absolute difference of the two error complements and check them against D and the original volume mismatch, respectively. Verify reported overlap against one minus false negative error. Any failure of these additional checks suppresses the entire affected region, with the failure count disclosed. Do not substitute these diagnostics into any estimate. Preserve zero intersections separately under the original rule.

Check the loss decomposition directly using integer set intersections for all nonempty pairs of toy masks over a five-element universe, including zero overlaps. Verify each eligible aggregate against independent sums and each bootstrap against multiplicity weights. The synthetic verification checks measurement algebra only. All comparisons based on redundant fields in the original export share a source, so they cannot verify raw mask geometry or identify the origin of any field discrepancy.
