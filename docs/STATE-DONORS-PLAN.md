# Does a repeat-scan forecast need local reference scans?

## Question and prior knowledge

If a researcher can use twelve other people's calibration scans, what is the
cost of drawing those scans from other acquisition groups instead of the
person's own group? Compare the two policies on **the same withheld fMRI
targets**, using the same weight for the donor reference. A donor here
contributes one precomputed connectivity vector.

Publish this plan before computing any new donor comparison. This is a
prespecified exploratory reanalysis of an already studied release. The
[previous replay](STATE-REPLAY-RESULTS.md) reported a 16.16% gain over
personal history using all 25 local peers in release order. The earlier
[repeatability](FMRI-REPEATABILITY.md), [center maps](ATLAS-CENTERS-RESULTS.md)
and [cross-modal contrasts](CONNECTOME-CONTRASTS-RESULTS.md) are known.
They motivate testing how much a local reference matters. They supply
neither independent validation nor additional participants.

The **primary estimand** is the increase in expected mean squared error
(MSE) when replacing the local reference with the external reference,
divided by the personal history MSE. Hold the total donor count fixed.
A positive value favors local donors. A negative value favors external
donors. A small or uncertain difference cannot establish equivalence.
Also show how each policy compares with personal history. A favorable
comparison between two policies can occur when both are worse than
history alone.

## Inputs and information boundary

Use only the existing private cache of the full-duration Desikan archive
from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), described in
[NeuroImage](https://doi.org/10.1016/j.neuroimage.2021.117864).
Credit the authors and identify the donor comparisons as new analyses
of their processed connectivity estimates.

* Require the [source manifest](../scripts/connectome.lock.json) SHA-256
  `5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c`.
  Require `eeg-fmri_connectomes_desikan.zip`, 33,881,215 bytes, publisher
  MD5 `def75312aec82a0520b255889235d413` and SHA-256
  `b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346`.
  No download, alternate duration, atlas, registration or raw-image
  processing enters this analysis.
* Use the [streaming reader](../scripts/connectome_contrasts.py). Require
  all seven recorded SHA-256 values under `codeSha256` in the [published evidence](https://github.com/alovladi007/CERBRO-OS/blob/5de656328aa165b03be45f8d3ed0283bbdac4359/web/lib/connectome-contrasts-evidence.mjs).
  Require precisely the four
  expected MAT members. Keep the published center and person key together.
  Check unique nonempty person labels within group, expected methods,
  bands and atlas, distinct nonempty session keys for repeats, unique
  fMRI vectors, finite nonconstant data and 2,278 undirected edges per
  vector in released order (68 regions). Permit the original empty
  singleton session labels. EEG participates only in input validation.
* Require 72 people and 121 sessions in the following groups and order.
  The counts must include exactly three people with two sessions and
  23 with three in the repeated group. Retain everyone. Reject incomplete
  inputs, duplicates or inconsistent counts. No adjustment, normalization,
  edge selection, learned weights or model selection.

| Acquisition group | People | Sessions | Role |
| --- | ---: | ---: | --- |
| 64Ch1_5T | 16 | 16 | External donors |
| 64Ch3T | 26 | 75 | Targets, personal calibration and local donors |
| 64Ch7T | 9 | 9 | External donors |
| 256Ch3T | 21 | 21 | External donors |

In the primary analysis, withhold the **last released array entry**
from every repeated person before constructing any calibration reference.
These 26 targets are never donors or inputs to another forecast. The
remaining 49 entries are the personal histories. Use source array order
without sorting labels. For person i, let k be the number of remaining
entries (one or two), H their arithmetic mean, R the last calibration
entry and Y the withheld target. When k is one, H and R coincide.
A local donor contributes only their first calibration entry. Exclude
the target person's entire history from their own donor pool. An external
donor contributes their sole scan.

Session times, intervals, order of collection across people and donor
availability at prediction time are unverified. The information boundary
is a property of this replay. It cannot demonstrate out-of-time or
prospective performance.

## Fixed donor policies

1. **Local.** Select twelve distinct people uniformly without replacement
   from the 25 eligible local donors for each target.
2. **External.** Select four distinct people uniformly without replacement
   in each of the three external groups. The three selections are
   independent. Each group has weight one third despite different sizes.

Twelve is divisible by both three and two, so we can omit a source group
without changing the total budget or favoring a larger surviving group.
It also permits a delete-one check within every group. In either policy
the reference P is the unweighted mean of the twelve selected scans.
The forecast is **(kH + P)/(k + 1)**, so all donors together carry the
weight of one personal scan. No estimate uses a target-dependent choice
of reference. Report expected loss over all allowable selections. Never
search for a good panel, count panels as replications or treat a single
random draw as the result.

## Exact expected loss

Write D = 2,278 and `L(v) = sum(v²) / D`. For each donor stratum s
available to this target, let N be its eligible population size, m its
draw count, w = m/12, μ its vector mean and
`V = sum_j L(donor_j − μ) / (N − 1)`. Local selection has one stratum.
Use the current eligible donors after any exclusions. Then

* `M = sum_s w_s μ_s` is the reference averaged over panels.
* `Q = sum_s w_s² (1 − m_s/N_s) V_s / m_s` is the mean coordinate
  variance of the panel reference. It includes the finite population
  correction for sampling without replacement.
* For a forecast `A + bP` its exact expected loss is
  `L(A + bM − Y) + b² Q`. For the combined rule use `A = kH/(k + 1)`
  and `b = 1/(k + 1)`. For the donor-only baseline use the zero vector
  for A and b = 1. Averaging donor predictions before scoring would
  omit the second term.

Compute each loss over edges within target, then average losses equally
over target people. Report the MSEs of H, R, both donor-only references
and both combined forecasts. For each donor-based forecast give the
two mean loss terms separately so the cost of finite panel sampling is
visible. Write h for the mean history loss, l for the local combined
MSE and e for the external combined MSE. Report

* **Primary penalty** `(e − l) / h` and absolute difference `e − l`.
* Local gain `1 − l/h` and external gain `1 − e/h`. Check that local
  gain minus external gain equals the primary penalty.

All ratios use **means of losses before division**. Never average
person-specific ratios. Use fractions internally. Express the penalty
as percentage points of gain and gains as percentages when displaying
them. Preserve negative values.

## Uncertainty and sensitivity analyses

For the primary release-order comparison compute paired, approximate
95% intervals for the penalty, absolute difference and each gain.
Use a **stratified delete-one participant jackknife**, conditional on
the four observed groups. Delete each of the 72 people once, with every
session and every role removed. Deleting a local person leaves 25 targets
and 24 candidate local donors per remaining target. Deleting an external
person leaves 26 targets and reduces only that donor stratum's size.
Rebuild all eligible references, finite population corrections, losses
and ratios for each deletion, retaining twelve donors and the original
group weights. Never freeze estimated references for this calculation.

For any reported statistic θ, let θ_sj be its value deleting person j
in group s, n_s the original number of people in s, and t_s the arithmetic
mean of that group's n_s deletion values. Use

`SE² = sum_s [(n_s − 1)/n_s] sum_j (θ_sj − t_s)²`.

Use the undeleted estimate plus and minus `1.959963984540054 × SE`.
Do not bias-correct, clip or treat the 72 deletions as independent
outcomes. Describe a directional primary difference in this replay only
if the interval is strictly above or strictly below zero and SE is
positive. If SE is zero, show the coincident endpoints and flag the
degeneracy without a directional claim. The intervals are approximate,
especially for small strata, and cannot capture variation between new
centers. The three secondary intervals are descriptive.

Repeat the point calculations under exactly four separate sensitivity
conditions. They receive no intervals, ranking or role in choosing the
primary comparison.

* Reverse each repeated person's complete array, withhold its new last
  entry, and rebuild every personal and donor reference. Only this
  sensitivity changes the target and order. All three external groups
  remain available.
* In original order omit one external group at a time, in table order.
  Each of the two surviving groups supplies six donors, each with weight
  one half. Keep every target, personal calibration and local donor
  unchanged. Omitted people contribute only to the initial release
  verification. Never combine these omissions with reversal or with
  one another.

## Prior replay, arithmetic checks and stops

Before reporting a new comparison, reconstruct the earlier history,
recent, all-25-local-donor mean and all-25 combined MSEs in both orders.
Use [the previous runner](../scripts/state_replay.py) with SHA-256
`4e74f1628c988dfad9e263d70e33d836953639a2a8d39bedb949a486922b3ccc`
and [protocol](STATE-REPLAY-PLAN.md) SHA-256
`f029ed62e4134440b53ee4d7154980d4e85ec5675e6f5ec960f109020464a008`.
Verify against these [published Desikan fMRI values](../web/lib/state-replay.mjs).

| Order | History | Recent | All local donors only | Combined, all local donors |
| --- | ---: | ---: | ---: | ---: |
| Release | 0.033172051712285 | 0.0401901366965461 | 0.034196300044547316 | 0.027810686868364607 |
| Reversed | 0.03493392340631794 | 0.042539298955256696 | 0.03249257750424613 | 0.0283256630862474 |

In each order the mean prediction term for local donor-only and local
combined loss must match the corresponding all-25 loss. Their remaining
terms must equal the sampling penalties. These checks isolate the new
budget comparison from any change to the earlier personal forecast.

* Independently verify all five undeleted scenarios against a second
  expected-loss calculation based on donor inclusion probabilities.
  For donor j in stratum s use `m/N`. For two distinct donors in the
  same stratum use `m(m − 1)/(N(N − 1))`. Across strata use the product
  of marginal probabilities. Expand the squared loss with the reference
  equal to the sum of included vectors divided by twelve.
* On small generated examples enumerate every admissible donor selection,
  including unequal group sizes, unequal history lengths and sampling
  a whole stratum. Check the expectations, deletion estimates and interval
  arithmetic against direct loops. Perturb all withheld vectors and
  confirm the inputs to scoring stay fixed apart from the targets.
  Exercise repeated keys, insufficient donors and invalid denominators.
* Require finite quantities, N ≥ 2, 1 ≤ m ≤ N, nonnegative losses and
  strictly positive **mean history MSE** in every scenario and deletion.
  A zero loss for one person or a zero donor variance is valid. Use
  binary64. Require absolute disagreement at most 10⁻¹⁰ for independent
  scalar checks and at most 10⁻¹² for the eight published MSEs. Do not
  round before scoring. A violated condition, failed check or nonfinite
  measurement blocks the study. Preserve failures and publish any
  necessary amendment before changing the design.

Use CPython 3.12.16, NumPy 2.3.5 and SciPy 1.17.0 on Linux with one
numerical thread. Stream one center at a time, avoid writing intermediates
and require peak process resident memory below 260 MiB. Verify source,
plan and method commitments before and after analysis. Require two
separate offline executions to produce byte-identical aggregate JSON
before release. Report input and implementation fingerprints, software
versions, coverage, checks and aggregate measurements only. Keep labels,
vectors, panel assignments, forecasts, person-level losses and individual
deletion estimates private.

Only one acquisition group has repeats. This study compares reference
sources for a fixed group of targets. Scanner, acquisition, processing
and population differences can coincide. Group and person labels cannot
verify cross-center identity. These results cannot establish a biological
mechanism, validate a physical device or individualized brain simulation,
or support clinical use.
