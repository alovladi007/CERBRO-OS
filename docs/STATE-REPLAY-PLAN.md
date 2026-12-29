# Held-out session replay for the Brain Digital Twin Lab

## Question and timing

Does a fixed combination of a person's calibration history and other people's
first observations reduce prediction error on that person's withheld scan?
The primary target is the full-duration Desikan fMRI connectivity vector.
The primary comparator is the person's own calibration mean. A gain requires
lower mean squared error. A positive lower endpoint of the paired interval
is required to describe the gain as consistent in this replay. Retain every
negative or equivocal result. Check against all simple comparators before
drawing a conclusion.

Freeze this protocol publicly before running the new forecasts. This is a
retrospective replay with a forward information boundary. These participants
already contributed to the platform's [cross-center analysis](CONNECTOME-PROTOCOL.md)
and [within-person repeatability audit](FMRI-REPEATABILITY-PLAN.md). Their
reuse limits the study to exploration. The source provides session labels
and an array order. We have no independently verified acquisition timestamps,
elapsed intervals or evidence of prospective enrollment for this comparison.
"Last" below always means the last entry in the released session array.
A genuine prospective test would freeze the same rule before collecting
the next timestamped scan, with the peer reference already available.

## Data and eligibility

Use the pinned full-duration Desikan and Destrieux archives from
[Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103)
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
See the [original publication](https://doi.org/10.1016/j.neuroimage.2021.117864).
Verify the exact sizes and SHA-256 values in
[the existing manifest](../scripts/connectome.lock.json). Analyze only
the 64-channel 3 T acquisition group with repeated measurements. The
previous inventory identifies 75 sessions from 26 people in this group.
The other 46 people each have a single session and cannot supply a paired
test. Require all 26 people, at least two sessions each, unique person
labels, distinct nonempty session labels within person, unique fMRI vectors,
expected method and band names, finite nonconstant vectors and aligned
session identities for the two atlases. Refuse an incomplete release.
Use source order without sorting labels or estimating chronology.

Each full Desikan scan supplies 2,278 undirected edges over 68 regions.
Secondary analyses repeat the procedure for Destrieux (10,878 edges over
148 regions) and for the five concatenated EEG imaginary-coherency bands
in each atlas. Weight bands equally. Use the supplied scales with no
standardization, fitted coefficients, model search or threshold selection.
Each modality predicts its own withheld vector. EEG available at the target
session never enters any forecast. Reusing one participant across atlases
and modalities provides sensitivity checks only.

## Fixed forecasts and comparators

Withhold the final entry from **every** participant's history before computing
any reference or prediction. This leaves 49 calibration entries and 26 target
vectors per modality and atlas. For participant i, let k be their number of
calibration entries. Construct these vectors using calibration data only.

1. **Most recent** uses i's last calibration vector.
2. **History** uses the arithmetic mean H of i's k calibration vectors.
3. **Peers** uses the arithmetic mean P of the first calibration vector
   from each of the 25 other people. No participant contributes to their
   own peer reference.
4. **Combined** uses (kH + P)/(k + 1). The peer reference has a fixed weight
   equal to one additional calibration observation.

Compute the error of each forecast as the mean squared difference over all
coordinates of one withheld vector. Average errors equally over people.
For each comparator report the relative reduction 1 − mean combined error
divided by mean comparator error. Require positive comparator mean losses.
Report participant counts with lower, tied and higher combined error
versus the history mean using tolerance 1e-12 times the mean history error.
Do not export individual losses or rankings.

## Order and drift checks

Report the mean signed shift and mean absolute shift between the target's
coordinate average and that person's history coordinate average. These are
descriptive shifts on the release scale. Averaging coordinates can hide
offsetting changes. Acquisition, measurement and processing effects cannot
be separated from physiology here.

Repeat the full paired comparison under these fixed stress checks.

- Reverse each person's session array, withhold its new final entry and
  rebuild every calibration reference. This probes dependence on file order.
- Keep the original forecasts fixed and multiply the withheld target by
  0.90 and 1.10 in separate sensitivity checks. These are artificial scale
  changes in the released vectors, with no clipping or biological
  interpretation. They do not represent additional scans or measured drift.

## Uncertainty, verification and release

Use NumPy PCG64 seed 3905106 to draw a 10,000 by 26 array of participant
indices with replacement from the source array order. Reuse the same draws
for all methods, comparisons, modalities, atlases and stress checks. Keep
each person's losses paired, hold predictions fixed, recompute mean errors
and their ratios for each draw, and report 2.5th and 97.5th percentiles by
linear interpolation. Intervals condition on this cohort, its calibration
records and the fitted peer references. Shared peers induce dependence.
These intervals do not capture full training uncertainty or site variation.
The secondary checks are descriptive and do not replace the primary endpoint.

Verify the implementation against literal participant and edge loops on
generated arrays, perturb held-out data to test isolation, and check that
every issued gain matches its reported errors. Record input, protocol and
runner digests plus software versions and participant counts. Release only
aggregate summaries. Leave the source cache untouched and keep individual
features, forecasts and labels out of the browser and Git.

This exercise evaluates a simple state estimate on released connectivity
summaries. It cannot validate hardware calibration, establish causal neural
dynamics, simulate an individual brain, generalize to other sites or support
clinical decisions.
