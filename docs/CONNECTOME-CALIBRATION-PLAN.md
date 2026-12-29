# Can local EEG references reduce error at a held-out center?

## Scope and prior evidence

Can four other people's EEGs improve absolute fMRI map prediction at a
held-out acquisition group, with **no local fMRI for calibration**?
A center-wide shift in EEG could displace every predicted map. Subtract
the prediction from a small local reference panel and restore the
training fMRI mean. This removes common displacement but adds noise
from sampling the panel and may discard useful group information.

The [original five-band study](CONNECTOME-RESULTS.md) lost to the training
mean in all four groups. The [nested follow-up](CONNECTOME-SHRINKAGE.md),
[center maps](ATLAS-CENTERS-RESULTS.md), [alpha edge contrasts](CONNECTOME-CONTRASTS-RESULTS.md),
[fMRI reference study](STATE-DONORS-RESULTS.md) and [session distances](SESSION-DISTANCE-RESULTS.md)
are known. This question concerns a fixed EEG-only adjustment of the
original absolute predictions. There is no model selection or access
to a new cohort. The original matched versus mismatched difference
already fixes one algebraic check below. Freeze the plan before seeing
any new scores or decompositions. All interpretation is exploratory.

## Release and verification gates

Use only the existing private, canonical directory outside the source
tree. Require the regular, nonsymlink file
`eeg-fmri_connectomes_desikan.zip`, 33,881,215 bytes, publisher MD5
`def75312aec82a0520b255889235d413` and SHA-256
`b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346`.
Use the full-duration processed Desikan estimates from Wirsich et al.,
[Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Credit the authors and label the calibration as a new analysis.
No downloads, extraction, new linkage, alternative atlas or duration.

Verify these SHA-256 commitments and check the archive and method
(including this protocol and new operator) both before and after the
analysis. Read only the four MAT members named
`eeg-fmri_connectomes_desikan_scrubbed_GROUP.mat`.

| Path | SHA-256 |
| --- | --- |
| `scripts/connectome.lock.json` | `5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c` |
| `scripts/connectome_contrasts.py` | `b11d218909e879f01ab1a1403bdee200e560dc80b23bad537483ddb4105302c3` |
| `scripts/contrast_statistics.py` | `bb6b6ca2251a80c317ae031f568e86aa64ae4c13f360769ff997fe7506995d6e` |
| `scripts/connectome_study.py` | `31d747988f20c9ef7bcd3690468986d2f48978f6c56470cb5a953ee0f05f44e9` |
| `scripts/connectome_sessions.py` | `dbfced9b8a73e99f4d04f833876bb482f0cd2f8a3cf47cc88d80ba0039a32b79` |
| `scripts/connectome_fetch.py` | `f9a96ef9edd0ce1b12cb780650590bff5505e9ab4dea65a3ff025f257f757f9c` |
| `scripts/physionet_fetch.py` | `ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee` |
| `scripts/graz_fetch.py` | `48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d` |
| `docs/CONNECTOME-PROTOCOL.md` | `ddf4f1eb6ccce62e44030cd4852d6160273bd87e01c01eca42c986cf9aa7468e` |
| `web/lib/connectome-evidence.mjs` | `2d22157ebd99ebcbb1da90e31b112f97929d7e2b56fddb5778b28b631be6466c` |

Require 72 people, 121 sessions and this release order. Assign every
session of one person to the same fold. Use the acquisition group and
person key jointly. Verify the atlas, distinct nonempty person keys
within group, paired records in the same session structure, distinct
nonempty repeat labels and all prior method and band checks. Allow the
original empty singleton labels. Reject duplicate fMRI vectors or
duplicate five-band EEG vectors across sessions. Require 68 regions and
2,278 finite nonconstant undirected edge measurements per map in
released order. Check keys, session counts, fMRI and alpha vectors
against the pinned streaming reader. Use all sessions. Average within
person before fitting or scoring. No exclusions or imputation.

| Group | People | Sessions | Session structure |
| --- | ---: | ---: | --- |
| 64Ch1_5T | 16 | 16 | 16 singletons |
| 64Ch3T | 26 | 75 | 3 people with two, 23 with three |
| 64Ch7T | 9 | 9 | 9 singletons |
| 256Ch3T | 21 | 21 | 21 singletons |

## Frozen model and local calibration

Hold out each entire acquisition group in turn. Fit only to the other
three groups, weighting training people equally. Concatenate delta,
theta, alpha, beta and gamma imaginary coherency (`cohi`), 11,390 EEG
features. Keep unscaled fMRI targets. Use the original kernel ridge rule,
standardizing each feature by its training mean and population standard
deviation (replace scales below 10⁻¹⁰ by one). With standardized training
EEG X, held EEG T, training fMRI Y, p features and m the training-person
mean fMRI map, the original predictions are

`P = m + (T Xᵀ / p) (X Xᵀ / p + I)⁻¹ (Y − m)`.

Use the published weights and independently solve for centered outputs.
Verify all original per-group and equal-group MSEs for the training mean,
original predictions and wrong pairings against the published
`desikan-full / cohi / forward` values before any calibration comparison.

For each held target i, choose k = 4 distinct other people uniformly
without replacement from the same group of n people. Four is half of
the smallest group's eight available peers. Call that panel A. The
**matched** calibrated estimate is `m + P_i − mean(P_a, a in A)`.
Choose j uniformly outside A and i. The **mismatched** negative control
is `m + P_j − mean(P_a, a in A)`. Use exactly the same panel for both
arms. No EEG from i enters the wrong prediction. The original mismatch
uses P_j alone. P_j depends on j's EEG and the training group only.
Apply no postprocessing, clipping or target-derived adjustment.

Average squared error over edges, then uniformly over all admissible
panels and substitutions, then equally over people within center.
Report coverage via the center totals of `n × choose(n−1,4)`
target-panel assignments and `n × choose(n−1,4) × (n−5)` ordered comparisons.
These assignments share people. A deployment would need the reference
EEGs available when making a prediction. The replay establishes no
calendar order, acquisition independence or feasibility of that access.

## Exact losses and controls

Within a held group define a vector inner product as the mean of products
over edges, with squared norm denoted by `|| ||²`. Use equal person
averages E. Let `d_i = P_i − m`, `r_i = y_i − m` for held fMRI y,
`q_i = d_i − E d`, `V = E ||q_i||²`, `C = E ⟨q_i,r_i⟩` and
`a = n/(n−1)`. The common displacement cost
`S = ||E d||² − 2 ⟨E d,E r⟩` can be negative. Report the following
components and losses by center and pooled.

* Training mean MSE `B = E ||r_i||²`.
* Original MSE `U = B + S + V − 2 C` and original mismatch
  `W = B + S + V + 2 C/(n−1)`. Separate the common term S from the
  within-group contribution `V − 2 C`.
* For calibration, the expected squared correction is
  `D = a (1 + 1/k) V`. Distinct centered vectors have mean inner
  product `−V/(n−1)`. Given i the mean correction is `a q_i` for
  a match and zero for a mismatch. This gives matched MSE
  `L = B + D − 2 a C` and calibrated mismatch MSE `M = B + D`.
  Report the contribution `D − a² V` of sampling a finite panel to L.
  Averaging predictions before squaring would miss this contribution.
* Require `M − L = W − U`. The absolute pairing advantage is fixed
  by the prior predictions. It is a falsification check, never a new
  independent discovery. Require `L − U = −S + D − V − 2 C/(n−1)`.
  Check the original losses directly, including all ordered mismatches.

Independently verify both calibrated losses at every undeleted center by
looping over each i and j distinct and sampling k from the other N = n−2
people analytically. For this pool use its mean prediction and add
`(1 − k/N)/k` times the sum of squared distances from that mean divided
by N−1. This is the finite population variance of the panel mean.
Check the matched panel variance term separately using the n−1 pool.
Validate the formulas with exhaustive small generated examples, including
a panel that fills the entire conditional pool. Check that adding any
common vector to all P leaves L and M unchanged, and that altering only
held fMRI cannot change predictions. Exercise pure common displacement,
variable predictions, an opposing relationship, zero spread, unequal
group sizes, inadequate peers, invalid inputs and failed source gates.

## Comparison hierarchy and uncertainty

Average losses equally over four centers **before** taking ratios.
The primary gain is `1 − L/B`. The first secondary gain is `1 − L/U`,
the improvement over the original model. The negative control gain
`1 − L/M` is descriptive only. Give corresponding absolute reductions
`B − L`, `U − L` and `M − L`. Positive always favors calibration.
Report gains and reductions also by center, and a descriptive sensitivity
weighting centers by n/72, equivalent to equal weight per person.
Never average ratios. Do not pool the two weighting policies.

For the six equal-center statistics use a stratified delete-one-person
jackknife. Delete each of the 72 people once with all their sessions and
roles. Refit training scales, means and models in every affected fold.
Rebuild all panels and mismatch pools with the remaining people and the
same k. Recompute the complete equal-center statistics. For each
statistic θ, let t_s be the mean of its deletion estimates within group s
of original size n_s. Use

`SE² = sum_s [(n_s−1)/n_s] sum_j (θ_sj − t_s)²`.

Give the original estimate ± 1.959963984540054 SE. Do not bias-correct or
clip. Describe a directional primary difference only for positive SE and
an interval strictly on one side of zero. Otherwise report uncertainty
or degeneracy. Describe a calibration advantage only if the primary gain
and the gain over the original model both have positive lower endpoints
and positive SE, and the matched loss is below the calibrated mismatch.
Report each failed condition. The other comparisons cannot rescue a
failed primary endpoint. These approximate intervals condition on four
observed groups and cannot quantify between-center generalization.
No independent-panel, edge or fold inference.

## Release conditions

Use binary64. Require n ≥ k+2, all ratio denominators above 10⁻¹⁴,
finite values, nonnegative losses and sampling variance (round negative
noise no larger than 10⁻¹² to zero). Require agreement within 10⁻¹²
absolute for published losses and 10⁻¹⁰ absolute plus 10⁻¹⁰ relative
for independent numerical checks. Stop both the study and export on any
failed check, changed dependency, invalid support, violated budget or
disagreement between runs. Report only a general failure reason and
freeze an amendment before changing any gate. Keep negative results.

Require two fresh sequential offline Linux runs with CPython 3.12.16,
NumPy 2.3.5, SciPy 1.17.0 and one numerical thread. No bytecode writes.
Require peak process RSS below 180 MiB and at most 180 CPU seconds per
run. Publish only byte-identical, sorted, two-space indented UTF-8
aggregate JSON with a final newline, at most 24 KiB, including provenance,
sample counts, control outcomes, estimates, uncertainty and limitations.
No individual rows, identifiers, panel assignments, predictions, model
weights, deletion values, private paths or raw inputs.

Site, scanner, montage, population, motion, preprocessing and repeated
session counts may contribute to displacement or dispersion. The released
keys cannot verify identity or anatomical registration across centers.
This is a technical assessment of processed multimodal pairing in the same
observed groups. No causal attribution, biological mechanism, external
validation, raw-image qualification, device or clinical claim follows.
