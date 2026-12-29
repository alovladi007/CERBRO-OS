# Can EEG predict differences in fMRI connectivity at a held-out center?

This exploratory follow-up addresses the [paired multimodal research goal](RESEARCH-ECOSYSTEM.md).
The [five-band prediction errors](CONNECTOME-RESULTS.md),
[alignment of group maps](ATLAS-ALIGNMENT-RESULTS.md),
[center comparisons](ATLAS-CENTERS-RESULTS.md),
[repeatability](FMRI-REPEATABILITY.md) and [session replay](STATE-REPLAY-RESULTS.md)
are already known. Freeze this plan publicly before measuring any new contrasts.
All analyses reuse the same people. A gain on differences cannot overturn the
earlier negative result for predicting absolute individual maps.

## Question and inputs

An EEG difference on a specific connection may predict an fMRI difference on
that same connection, even when an overall group map tells us little about
individual variation. Learn one conversion factor across all connections using
three centers and score it at the fourth. Test whether the relationship also
appears across sessions within the same person.

Use the processed full-duration matrices and labels from
[Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Require the byte
counts, publisher MD5 and SHA-256 in [the manifest](../scripts/connectome.lock.json),
whose SHA-256 is `5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c`.
No shorter recordings, added subjects, alternate bands or tuning.

* Use full Desikan (68 regions, 2,278 edges) as primary. Repeat the fixed
  analysis on Destrieux (148 regions, 10,878 edges) as a sensitivity check.
  Check homologous label pairs and use the row-major upper triangle without
  the diagonal in the published order.
* Require all four acquisition groups in order 64Ch1_5T, 64Ch3T, 64Ch7T,
  256Ch3T, with 16, 26, 9, 21 people respectively. In 64Ch3T require three
  people with two sessions and 23 with three. Everyone else has one. Verify
  72 distinct group and person keys, 121 sessions, nonempty distinct labels
  for repeats, matching session identities and order across atlases,
  unique fMRI vectors, the expected methods, bands, vector lengths,
  finiteness and nonconstant measurements. Allow empty singleton session
  labels as in the original release. Stop on any inconsistency.
* Let X be alpha-band imaginary coherency (`cohi`) and Y be fMRI. At each
  session, for each modality separately, remove the joint least-squares fit
  of additive endpoint indicators and four connection classes (left–left,
  right–right, homologous cross-hemisphere, other cross-hemisphere), as in
  the [map protocol](ATLAS-ALIGNMENT-PROTOCOL.md). This fixed projection
  uses no other observations. Require design rank equal to region count
  plus two. Average the resulting vectors across sessions of each person.

## Cross-center test

Within each center form every unordered pair of distinct people. Use the
same orientation for both modalities. The 120, 325, 36 and 210 pairs amount
to 691 dependent contrasts. Subtraction cancels every additive pattern
common to a center. Let A, B, C at each center be the respective means of
ΔX², ΔY² and ΔX ΔY over edges and pairs.

For held center h, fit the signed, zero-intercept slope b as the sum of C
over the three training centers divided by their sum of A. Predict b ΔX at
every held edge. No held fMRI enters fitting or prediction. Score the
held mean squared error B − 2 b C + b² A. The **primary gain** is one minus
the mean held error divided by the mean B across the four folds, weighting
centers equally before taking the ratio. Report each slope, error, baseline
and gain too. Positive gain favors the model. Keep negative and negligible
values. Require positive denominators.

Compare with three fixed alternatives.

1. **Zero difference** has error B and is the primary comparator. It is
   exactly what any shared center or training-average fMRI map predicts.
2. **Different people** uses the fitted slope and substitutes an ordered EEG
   pair drawn uniformly from distinct people in that same held center,
   excluding both target people. Average over both orientations and all
   eligible assignments. Its exact mean error over target pairs is B + b² A.
   Every EEG pair is used equally often and its sign averages to zero.
   Report one minus matched error divided by this error, averaging errors
   over centers first. A better result than a mismatch alone is insufficient.
3. **Whole-map regression** uses the [original kernel ridge weights](../scripts/connectome_study.py)
   on the same adjusted alpha and fMRI person means. Standardize each EEG
   feature using only training people, resetting standard deviations below
   1e-10 to one. Divide the linear kernel by edge count, add the identity
   for the training solve and include the training intercept. Difference
   each held pair's predicted maps and score against the identical target.
   Report error and gain over zero as a descriptive active comparison.

## Controls and uncertainty

* For the slope only, repeat the between-person analysis separately with
  unadjusted maps and with just the first released session per person on
  adjusted maps. Keep the first entry regardless of its label. Its position
  does not establish chronology. Report point estimates for both controls.
* For the 26 people in 64Ch3T, use the original adjusted slope trained on
  the other three centers. Predict adjusted **within-person session
  differences** from EEG differences for the same two sessions. Average
  the squared error over edges and unordered session pairs within each
  person, then equally across people. The 72 session pairs share people.
  Compare with zero change and with swapping the two EEG sessions, which
  reverses the prediction. Report all errors and gains over zero and swap.
  This checks for variation beyond stable person and center effects.
* For each atlas give 95% conditional percentile intervals on the adjusted
  slope model's pooled gain over zero and mismatches and its within-person
  gains over zero and swaps. Make 10,000 participant bootstrap draws with
  NumPy PCG64 seed 3905113, in the center order above, drawing each center's
  original number of people independently with replacement. Redraw any
  center with fewer than two distinct people. Keep every session in its
  person's block. Weight distinct-person pairs by the product of the two
  multiplicities, omit self-pairs and normalize within center. Weight
  within-person errors by multiplicity. For the mismatch interval use the
  same moment formula B + b² A on each draw. Refit all slopes on every
  draw. Use common draws across both atlases and linear 2.5th and 97.5th
  percentiles. These intervals condition on the available centers and scans.
* As a conditional identity check on the primary gain only, independently
  permute entire EEG person means within each center and session-count
  stratum. Refit and rescore all folds each time. Use 19,999 draws, NumPy
  PCG64 seed 3905114, center order as above, session counts ascending and
  original person order. Report the central 95% gain range and the fraction
  at least as large as observed within 1e-12, adding one to numerator and
  denominator. This diagnostic assumes exchangeability within strata. No
  independent confirmation or formal multiple-hypothesis testing is claimed.
* Verify point losses against explicit differences, the mismatch formula by
  exhaustive assignment on small examples, and resampling against a separate
  direct calculation. Publish only aggregate metrics and provenance.
  Describe a primary improvement as consistent in this replay only if the
  lower bootstrap endpoint exceeds zero and the conditional tail fraction
  is below 0.05. Report center heterogeneity regardless.

Center subtraction and endpoint adjustment leave individual differences in
motion, acquisition quality, anatomy and spatial dependence unresolved.
Distances and independent participant linkage across centers are unavailable.
Scanner, montage and population effects can coincide. No raw-image validation,
identity matching, diagnostic interpretation, prospective forecast or inference
to a new population follows from this study.
