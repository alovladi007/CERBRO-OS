# What happens when the two imagery classifiers disagree?

This is an exploratory secondary audit of [published development results](IMAGERY-CALIBRATION-RESULTS.md). The aggregate outcomes are already known. This document fixes the calculations before running the audit. It supplies neither a prospective model test nor new participants.

## Question and evidence

For one-run personal calibration, when the donor and personal classifiers predict different instructed sides, which component does the equal-score blend follow and how often is that choice correct? Separately, what can the three released participant comparisons establish about the number of people for whom the blend exceeds **both** components in balanced accuracy?

Use only the following public commitments. Hash the bytes, parse the literal JSON in the evidence module without executing JavaScript, and stop on drift.

| Path | SHA-256 |
| --- | --- |
| `web/lib/imagery-calibration-evidence.mjs` | `2cf556fe76629b90f372d41298fd519cedd9e1e07967f83ddf48200e571d6e0c` |
| `scripts/imagery_calibration.py` | `efc35e1629bb1729f2893aae7853a564c8403340dbe2778919a41a52fdd624e7` |
| `docs/IMAGERY-CALIBRATION-PLAN.md` | `a91b7b43215073a20ea0f84897bf99ed4b6c7cbada1290351a9968841d7177b3` |

Use the same 40 targets, disjoint 20 donors and 600 retained run 12 cues (300 per side) in each comparison. Primary descriptive setting is central post-cue EEG after run 04 calibration. Repeat with personal runs 04 and 08 together. Run the same audit on one-run central pre-cue and anterior post-cue controls. They can carry cue history, neural or non-neural information. Neither establishes gaze. Never pool the conditions, shuffled-label repeats or donor omissions. No signal access, model fitting, validation split reuse or choice of weights.

## Cue accounting

The original solver classified signed scores ≥0 as right, including a zero mean of opposite scores. If both component decisions agree, the mean preserves that decision. When they disagree, the blend must match one and exactly one component must be correct. Score magnitudes and the number of exact zeros cannot be recovered.

Write B, P and D for blend, personal and donor. For each true side separately recheck all confusion supports and all three paired comparisons (B−P, B−D, P−D). Each comparison has one repeat. A correction means the first method alone was right, a loss means the second alone was right in that comparison.

- Among conflicts where the blend follows D, B−P corrections count right choices and B−P losses count wrong choices. Where it follows P, use B−D corrections and losses respectively.
- Require P−D corrections to equal B−D corrections plus B−P losses, and P−D losses to equal B−P corrections plus B−D losses. Compute both-right and both-wrong agreement counts by subtraction. Rebuild all three confusion rows and all six directional changes from the six disjoint cells and require exact equality.
- Pool by adding integer cells before division. Report conflict support, component and blend hits, which component was followed, net changes, and correct predictions attainable by choosing the correct component after knowing the answer. That last count is an unattainable reference. A zero denominator yields an undefined rate. There is no cue-level significance test or independence assumption.

## Participant accounting

For the same three comparisons require nonnegative integer win, tie and loss counts summing to 40. Each person contributes one balanced accuracy per model on the same two class denominators. The smallest possible nonzero difference is at least 1/(2 × 300 × 300), well above the original 1e−12 tie threshold. Thus actual ties define equivalence classes in these unshuffled comparisons.

Enumerate feasible integer histograms on all 13 weak orders of B, P and D. Include triple ties, each pair tied above or below the third, and six strict orders. Require all nine sign margins simultaneously and stop if no histogram is feasible. Report separate minima and maxima for B strictly above both, strictly below both and tied or above both. The endpoints are sharp **for those sign margins alone**. No inference of individual rankings, joint accuracy magnitudes or unseen cue records follows. Check against direct small-sample enumeration and incompatible cycles.

For each blend comparison show wins, ties and losses, the fraction winning out of all 40 and among non-ties, and the exact fraction of fair sign sequences with at least as many wins among the non-ties. Sum binomial coefficients through the upper tail and divide by two to the number of non-ties. If all tie, omit the conditional fraction and tail. Treat even a small tail as a **descriptive reference only**. Independent equiprobable signs conditional on a fixed fit and non-tie support are an assumption. All targets share a donor fit per signal setting, with overlapping training across settings. Independence and symmetry cannot be verified from the aggregate. Neither comparison alone establishes superiority to both. Do not combine the tails, make population claims, or reinterpret the original mean or bootstrap interval.

Use generated controls for score-zero behavior, side asymmetry, no conflicts, no ties, all ties, impossible margins, repeated comparisons and drift. Require deterministic JSON and a fresh repeat. Publish group counts and calculation provenance only.

Credit follows [the original plan](IMAGERY-CALIBRATION-PLAN.md). Schalk G (2009), EEG Motor Movement/Imagery Dataset 1.0.0, PhysioNet, DOI 10.13026/C28G6P, ODC Attribution 1.0. The task concerns instructed side in an existing development cohort.
