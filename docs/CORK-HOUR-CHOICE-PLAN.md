# Does the Cork comparison depend on which hour is chosen?

## One primary question

For every infant with fully usable excerpts on both sides of the original grade comparison, choose one grade 1 hour and one grade 2–3 hour. **What is the smallest possible mean within-infant difference in quiet-pair counts across all such choices?** Use grades 2–3 minus grade 1, in adjacent pairs per minute. This lower bound asks whether even unfavorable choices can preserve the direction. It does not estimate how the source investigators selected excerpts.

This is a secondary robustness analysis on previously studied recordings. Freeze it before accessing the hourly cache for this comparison. The [prior results](CORK-CONTINUITY-RESULTS.md) are known. The main contrast was +1.093 pairs per minute. The 16-infant paired sensitivity averaged all eligible hours within side and infant and gave +1.029 (95% interval +0.643 to +1.386). The complete-hour comparison gave +1.130 across partly overlapping groups, with 16 infants in both. The original main shuffle contrast was +0.023. Neither restricting to the smallest ordinal nor averaging all hours answers the question about arbitrary single-hour choices within those same infants.

## Locked inputs and eligibility

Use the same approved local `hours.json` only. No network, new acquisition, waveform access, individual reports, seizure fields or clinical comments. Credit John M. O’Toole, Sean R. Mathieson, Fabio Magarelli, William P. Marnane, Gordon Lightbody and Geraldine B. Boylan, *Neonatal EEG Graded for Severity of Background Abnormalities*, [Zenodo version 2.0](https://doi.org/10.5281/zenodo.7477575), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [Scientific Data descriptor](https://doi.org/10.1038/s41597-023-02002-8). The proposed change derives within-infant choice bounds and descriptive uncertainty from the existing hourly measurements.

Preserve the [original protocol](CORK-CONTINUITY-PLAN.md) at `ceee196c4114fc428c4ba659b040aa814b557955`, every acquisition and release stop, and the original reader. Require Linux CPython 3.12, NumPy 2.3.5 and a single numerical thread. Verify these SHA-256 commitments before and after each execution.

| Input | SHA-256 |
| --- | --- |
| Original protocol file | `318f2f4dea5dd592903a194cd0ff18acdcc19ab4cfbb0c4252d39ac1056ca712` |
| [Source checks](../scripts/cork_source.py) | `91380c6bcae27ee1176cbb38912f4a185a26e3495a8b2a2267f29d7257d9d941` |
| [Signal calculation](../scripts/cork_acquire.py) | `af9b988ac9d476cd93ee346deef9e08e02e47ac6fd9f9807c8ea5926c7f7448b` |
| [Offline replay](../scripts/cork_continuity.py) | `4cdeb867a31144c83cc61cc334a343ad413ac602a5f5deb797f7e823a24b353f` |
| [Public evidence module](../web/lib/cork-continuity-evidence.mjs) | `ddab8130afe89cbfeb93e888630399814c8b9c4133fe44aeb9f4aa2177ff07a1` |
| Hourly cache | `f203674b0df47f338bb15973b9568f7620e1e0e17267b87941f58b3035fd75f9` |
| Archive digest recorded in the cache | `6e92f7436bbca9a203a8d8c30e207fd210c3ee19a43374688ac49b08e0d8949f` |

1. Require the original private-file checks, complete keyed frame and table commitments. Replay the original report with `cork_continuity.run` and require equality to the entire parsed public evidence, including all prior support, controls, intervals and undefined-draw counts. Require 53 infants, 169 distinct hours, 10,075 usable minutes, 65 invalid minutes, zero ties, 1,176 rejected seconds, both original acquisition groups and no change of acquisition group within an infant. This verifies the summaries and inherited commitments. There is no fresh inspection of raw signals.
2. Recover the original paired group at the existing 45-minute minimum. Require 16 infants, 37 grade 1 hours with 2,212 usable minutes and 28 grade 2–3 hours with 1,679 usable minutes. Reproduce its observed paired mean difference from hourly counts to absolute tolerance 1e−12. Exclude grade 4 throughout the new analysis.
3. For **both** observed and shuffled calculations keep only hours with 60 usable minutes, no rejected seconds, invalid minutes or ties. Require that the infants contributing both sides remain exactly the same 16. Never fill a missing minute, replace an hour with another infant's recording or join across excerpts. Ordinals distinguish excerpts only. The data supply no elapsed time between them.
4. Require at least five infants with more than one possible pair of complete hours. For privacy, require at least five infants with differing possible pair contrasts separately in each of the observed and shuffled calculations. If either support check fails, withhold all new estimates and return only a generic insufficient-support status with previously public coverage. Do not disclose which infants, counts of small subgroups or the failing side.

## Exact single-hour choices

A usable minute has 12 relatively quiet seconds by the original rule. An hour's `adjacent` total counts quiet–quiet neighbors within its 60 complete minutes. Each total is an integer from 0 to 660. The expectation of 2.2 pairs per minute cancels in every paired difference.

For infant i form the Cartesian product of the two complete-hour sets. Every pair contributes its integer difference d = grade 2–3 total minus grade 1 total. Retain distinct hours even when their values coincide. Each infant has one to six choices because the release has at most five hours per infant. Give each infant equal weight. With 16 infants a complete selection has contrast sum(d) / 960. **The primary lower bound L is the sum of the 16 within-infant minima divided by 960.** The corresponding upper bound U uses maxima. No chosen hour or maximizing or minimizing identity may be released.

For a descriptive reference, choose one hour uniformly within each side, independently across sides and infants. This is a specified selection model. It makes no assertion that real excerpts are interchangeable or sampled at random. Compute its exact distribution without drawing a sample of choices.

- Start with one way to obtain sum zero. For each infant in ascending private numeric key order add each of that infant's differences to every existing sum and accumulate integer multiplicities. Preserve ties. The total number of ways must equal the product of the per-infant choice counts and be at most 6 to the power 16.
- Report L, U, the uniform-choice mean, the probability of a nonpositive contrast including exactly zero, and the central 95% choice range. For each endpoint use the first ordered sum whose cumulative count times 40 reaches at least 1 or 39 times the total, respectively. Divide sums by 960. These discrete quantiles describe choosing different excerpts in this fixed set of infants. They are distinct from sampling uncertainty.
- Independently reconstruct every multiplicity by adding shifted integer arrays in reverse infant order. Check exact support and endpoints against sums of marginal extrema. Check the exact expectation against equal-infant differences of complete-hour averages using rational arithmetic. Test generated ties, unequal hour counts, missing minutes, an entirely nonpositive distribution, zero on an endpoint, and small cases with brute-force enumeration. Permuting the order of the same hours must leave results unchanged.

## Negative control and uncertainty

Use the cached `shuffled` totals on the identical hours and hour-pair combinations. The original deterministic permutation within each minute retained all 12 quiet designations and broke their ordering. Repeat the exact choice calculation independently using those totals. This is one fixed shuffle, with its own adverse selection effect. Its lower bound can be negative even without a systematic association. Use the shuffled **uniform-choice mean** as the directional diagnostic. Do not subtract extrema chosen on different hours. This control cannot remove acquisition effects or prove a physiological mechanism.

Draw 10,000 samples of 16 infants with replacement using `numpy.random.default_rng(53170).integers(0,16,size=(10000,16),dtype=numpy.int64)` in ascending private numeric key order. Condition on this paired set. Each sampled infant contributes its entire choice set and both observed and shuffled totals. Do not resample hours, minutes or pair combinations as independent observations. For each measurement bootstrap L, U and the uniform-choice mean using respectively each sampled infant's minimum, maximum or mean difference. Verify all replicate means by direct indexing and by infant multiplicity weights to absolute tolerance 1e−12. Require all 10,000 draws finite for all six estimates. Take linear 2.5th and 97.5th percentiles. Keep bootstrap intervals separate from the exact choice range. No multiplicity adjustment, population guarantee or new independent replication is implied.

## Interpretation and stops

- A strictly positive L means every admissible selection kept the direction in this sample. L at or below zero means at least one choice erased or reversed the positive direction. Report support under infant resampling only if L and the lower endpoint of its bootstrap interval both exceed zero. Classify using unrounded values. Report null, negative and uncertain findings.
- If the shuffled uniform-choice mean's interval excludes zero, flag a residual directional control contrast and withhold any interpretation specific to timing. Otherwise describe control compatibility with zero. No control outcome justifies changing the endpoint, cohort or weights.
- Stop without new estimates on any source, runtime, parent-replay, frame, integrity, arithmetic or independent-check failure. Require two fresh serial processes with byte-identical aggregate output before release. No fallback to a subset, alternative grade split, artifact threshold, ordinal restriction or additional endpoint.
- Release only group-level support, method commitments, named estimates and intervals. Withhold individual extrema, per-infant counts, combination counts and frequencies, histograms, paths, keys, individual grades and records. Round nonpositive-choice probabilities to the nearest 0.1 percentage point with ties upward. Report interior probabilities rounding to 0% or 100% as “<0.1%” or “>99.9%” respectively. Preserve earlier small-group suppression. No raw files or request for another source are needed.

The bounds apply only to available, fully usable excerpts in one neonatal unit. They cannot cover unrecorded periods, residual artifacts, expert disagreement, sampling of excerpts before release, grade attributes other than timing or dependence across datasets. No clinical threshold, diagnosis, individual assessment or treatment decision follows.
