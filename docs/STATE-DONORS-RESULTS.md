# How much did local reference scans help a withheld fMRI forecast?

Using twelve people from other acquisition groups in place of twelve local
peers reduced the estimated gain over personal history by **2.27237 percentage
points**. The approximate conditional 95% interval ran from **−0.05178 to
+4.59651 points**. It includes zero. The primary comparison leaves the
direction uncertain. It also leaves room for a material local advantage,
so the two reference sources cannot be called interchangeable.

Both combined forecasts had lower expected mean squared error (MSE) than
personal history in this replay. A reference from other people used by
itself had higher error than personal history for either source. This
distinction matters when deciding whether to collect personal calibration
scans.

The [plan](https://github.com/alovladi007/CERBRO-OS/blob/9fb137241e43e2561395218cfc3aab05aa356986/docs/STATE-DONORS-PLAN.md)
was published before the new calculations. We already knew the
[earlier replay](STATE-REPLAY-RESULTS.md) using all 25 local peers and
the results for [repeatability](FMRI-REPEATABILITY.md),
[center maps](ATLAS-CENTERS-RESULTS.md) and
[cross-modal contrasts](CONNECTOME-CONTRASTS-RESULTS.md).
The [aggregate receipt](STATE-DONORS-RESULTS.json) records the complete
comparison, checks, inputs, versions and method digests.

## Who contributed to a forecast?

The previously studied release contains **72 people and 121 sessions**.
Only the 64-channel 3 T group has repeats. It provided **26 targets**,
one per person. We withheld the last entry in every person's released
array before any reference was built. Three people contributed one
calibration scan each and 23 contributed two each, for 49 calibration
scans and 75 observations in that group. The three outside groups
provided 46 single scans. They supplied donors only.

Here a donor contributes one processed fMRI connectivity vector.
For each target, the local policy draws twelve distinct people from the
other 25 and uses their first calibration scans. The external policy draws
four people without replacement in each outside group, independently
across groups.

| Acquisition group | People | Sessions | Eligible donors per target | Selected when used |
| --- | ---: | ---: | ---: | ---: |
| 64 channels, 1.5 T | 16 | 16 | 16 | 4 external |
| 64 channels, 3 T | 26 | 75 | 25 | 12 local |
| 64 channels, 7 T | 9 | 9 | 9 | 4 external |
| 256 channels, 3 T | 21 | 21 | 21 | 4 external |

For k personal calibration scans, let H be their mean and P the mean of
the twelve donor scans. The combined forecast is **(kH + P)/(k + 1)**.
The whole reference therefore receives the weight of one personal scan.
All comparisons use the same 2,278 undirected Desikan edges. Each
person's MSE averages equally over edges. Then each target person carries
equal weight. No target, EEG value or selected tuning parameter enters
the forecast.

## Expected error at the twelve-donor budget

The calculation averages **loss** over every allowable panel. Squaring
the error of the average prediction alone would omit the cost of drawing
a subset. The second column below is that first error term. The third is
the extra loss from panel selection, calculated exactly using the finite
population variance for sampling without replacement.

| Forecast | MSE of average prediction | Added sampling loss | Expected MSE |
| --- | ---: | ---: | ---: |
| Personal history | 0.0331720517 | — | 0.0331720517 |
| Last calibration scan | 0.0401901367 | — | 0.0401901367 |
| Local donors alone | 0.0341963000 | 0.0013196312 | 0.0355159312 |
| External donors alone | 0.0389057719 | 0.0022481073 | 0.0411538792 |
| History with local donors | 0.0278106869 | 0.0001675699 | 0.0279782568 |
| History with external donors | 0.0284462300 | 0.0002858171 | 0.0287320471 |

The average local combined prediction reproduces the earlier all-25-peer
forecast. Restricting it to twelve donors adds 0.0001675699 to MSE.
Switching those twelve donors to the external policy increases the
average-prediction term by 0.0006355431 and the sampling term by
0.0001182471. The two contributions sum to the observed difference
before rounding. They do not isolate a cause of the difference.

## Penalty and uncertainty

The primary penalty is the external combined MSE minus the local
combined MSE, divided by the history MSE. Each gain equals one minus
the corresponding combined MSE divided by the history MSE. These are
ratios of mean losses. The penalty equals local gain minus external gain
before rounding.

| Measurement | Estimate | Approximate conditional 95% interval | Role |
| --- | ---: | ---: | --- |
| External penalty, percentage points | +2.27237 | −0.05178 to +4.59651 | Primary |
| External minus local combined MSE | +0.0007537903 | −0.0000636348 to +0.0015712154 | Descriptive |
| Local combined gain over history | 15.65714% | 10.67697% to 20.63731% | Descriptive |
| External combined gain over history | 13.38478% | 9.32815% to 17.44140% | Descriptive |

The stratified jackknife removed each of the 72 people once, including
all their sessions and roles. Each deletion rebuilt donor pools,
sampling corrections, mean losses and ratios. Removing a local person
left 25 targets with 24 eligible local peers each. External deletions
left all 26 targets. Group weights and the twelve-donor budget stayed
fixed. We used the original estimate plus and minus 1.959963984540054
standard errors. The primary interval uses paired deletions directly.
Subtracting endpoints from the two gain intervals would ignore their
dependence.

The intervals condition on these four groups. The smallest has nine
people. Normal approximations can be unstable with small groups. Shared
references, repeated scans, edges and donor panels do not represent
additional independent participants. The earlier replay used a different
uncertainty calculation with the peer references held fixed.

## Four descriptive checks

| Change | History MSE | Local combined MSE | External combined MSE | Local gain | External gain | Penalty, points |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reverse session arrays | 0.034933923 | 0.028503213 | 0.029158760 | 18.40821% | 16.53168% | +1.87653 |
| Omit 64 channels, 1.5 T | 0.033172052 | 0.027978257 | 0.028786656 | 15.65714% | 13.22015% | +2.43699 |
| Omit 64 channels, 7 T | 0.033172052 | 0.027978257 | 0.028608472 | 15.65714% | 13.75730% | +1.89984 |
| Omit 256 channels, 3 T | 0.033172052 | 0.027978257 | 0.029210976 | 15.65714% | 11.94100% | +3.71614 |

Reversal withholds the original first entry and rebuilds all personal
histories and local references. Each separate omission keeps the original
targets and draws six donors from each of the two remaining external
groups. These point estimates come from the same people. They have no
intervals or role in selecting a reference or changing the primary result.

## Scope

Only one group supplied targets. Replacing reference scans tests a change
in **donor source** while keeping the target group fixed. The data cannot
establish performance on repeat scans collected at a new center.
Acquisition protocol, magnet strength, EEG montage, processing, motion
and population can vary together. No registration, physiology or raw
scanner quality checks were performed here. Participant labels are
scoped to acquisition group. Cross-center identity is unverified.

This exploratory reanalysis uses released array positions. Acquisition
timestamps, elapsed intervals and the availability of donors before
each target are unverified. A prospective test would need dated data,
a previously frozen reference and independent target acquisitions.
These findings cannot establish neural dynamics, validate a device or
an individualized brain simulation, or support clinical decisions.

## Checks and reproduction

The earlier four MSEs in each order reproduced exactly. An independent
calculation expanded squared error using the probability that each
donor or pair of donors appeared in a panel. Across all five scenarios,
the maximum absolute difference in MSE was below 1.39 × 10⁻¹⁷ and the
maximum difference in the four contrasts was below 3.06 × 10⁻¹⁶.
The [tests](../tests/test_state_donors.py) also enumerate every panel
in small generated examples, check all deletion calculations and
perturb withheld scans to detect information leakage.

Two separate one-thread Linux executions of the
[offline verifier](../scripts/state_donors.py) produced the same 10,931
bytes with SHA-256 `5dfa6ec210b46e1594a81be1f0af9c13a657f70c39d73a633240ccfb2592d8b2`.
Both exited successfully. They took 13.936 and 29.558 seconds with peak
resident memory of 74,168 and 74,260 KiB. Exact floating-point results
may depend on the numerical environment. Use CPython 3.12.16, NumPy 2.3.5
and SciPy 1.17.0. The [plan](STATE-DONORS-PLAN.md) and
[manifest](../scripts/connectome.lock.json) specify the input and gates.

Use the approved private folder containing the pinned full Desikan archive.
Set `STATE_REPLAY_DIR` to that folder and `PRIVATE` to a separate private
output directory. The reader verifies the original archive without
downloading or extracting files.

```sh
set -e
umask 077
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
export BLIS_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1 MALLOC_ARENA_MAX=2
python -I -B scripts/state_donors.py "$STATE_REPLAY_DIR" > "$PRIVATE/donors-1.json"
python -I -B scripts/state_donors.py "$STATE_REPLAY_DIR" > "$PRIVATE/donors-2.json"
cmp "$PRIVATE/donors-1.json" "$PRIVATE/donors-2.json"
cmp "$PRIVATE/donors-1.json" docs/STATE-DONORS-RESULTS.json
```

**Credit.** Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[NeuroImage](https://doi.org/10.1016/j.neuroimage.2021.117864),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The release provides the processed connectivity measurements. We added
the donor selection policies, expected losses and aggregate comparisons.
