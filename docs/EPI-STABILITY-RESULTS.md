# Slice timing changed the apparent stability of one scanner phantom

**Detrended temporal variance fell 23.17% after slice timing.** For
the same voxels and times, a model of interpolation applied to independent
noise predicted a 24.32% decrease. The observed decrease was **1.15
percentage points smaller**. The median within-voxel change in the
signal-to-fluctuation ratio was **+13.51%**. This apparent improvement
can arise from processing the same stored measurements. It cannot
establish better scanner performance.

We reused exactly the **one** water-phantom acquisition in the
[earlier study](EPI-WATER-PHANTOM-RESULTS.md). There were no additional
scans or human participants. The earlier reduction in successive-frame
differences was known before this follow-up. The [new plan](EPI-STABILITY-PLAN.md)
was published at `6b872dbcf75681b3ce3478b9ab5cfbbf7315a978` before
computing voxelwise stability or calibration. The [aggregate](EPI-STABILITY-RESULTS.json)
records all results, original inputs, numerical checks and script hashes.

## Matched measurements

The 3 T run contains 150 volumes at TR 3 seconds, each with 64 × 64 × 24
voxels at 5 mm spacing. The original eroded mask contained 13,575 voxels
on 20 of the 24 slices. We discarded four initial volumes, lost two
more targets at the run boundary and two to insufficient support after
discard. All 142 remaining targets at zero-based indices 6–147 were
used in both branches. There was no spatial resampling or realignment.

The strict operator rejected the missing `SliceEncodingDirection`.
The 24 offsets matched the third stored axis alone. We supplied increasing
index `k` in memory according to the original
[BIDS 1.2.0 convention](https://bids-specification.readthedocs.io/en/v1.2.0/04-modality-specific-files/01-magnetic-resonance-imaging-data.html)
and targeted 1.5 seconds after volume onset. The actual slice order was
not independently measured.

We removed an intercept, linear time and quadratic time in each voxel,
leaving 139 algebraic residual degrees of freedom. The change compares
the sum of detrended voxel variances with and without interpolation on
the same target frames. The pooled standard deviation is the square
root of the mean voxel variance.

| Measurement | Native | After slice timing |
| --- | ---: | ---: |
| Pooled temporal standard deviation in file units | 3.058800 | 2.681090 |
| Median signal-to-fluctuation ratio | 974.585 | 1,121.423 |
| Mean DVARS over 141 consecutive differences | 4.219518 | 3.275409 |

Each voxel's ratio divides its temporal mean by its detrended standard
deviation. The reported 13.51% is the median of the paired percentage
changes, calculated before aggregating across voxels. Dividing the two
separate medians would give a different answer.

## What interpolation can change by itself

A fractional time shift mixes neighboring samples. Even independent
noise can have smaller variance and additional dependence after that
operation. We computed the exact finite-window gain per slice for
independent input noise of constant variance over time, allowing
different scales across voxels. As detailed in the [plan](EPI-STABILITY-PLAN.md),
the gain is the total squared weight of the detrended interpolation
matrix divided by the residual degrees of freedom. We weighted these
gains by each voxel's measured native residual variance. This is a
model-based reference. It does not assume the observed noise was white
or identify how much of the observed effect was caused by any one
artifact.

| Measurement subset | Slices | Voxels | Observed variance change | Modeled change | Observed less modeled, points | Median paired ratio change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| All 142 targets | 20 | 13,575 | −23.17176% | −24.32252% | +1.15077 | +13.51048% |
| Shift below 1/6 TR | 5 | 2,976 | −9.68412% | −10.28245% | +0.59833 | +5.09378% |
| Shift from 1/6 to below 1/3 TR | 8 | 5,988 | −22.16840% | −23.57333% | +1.40493 | +12.66324% |
| Shift from 1/3 through 1/2 TR | 7 | 4,611 | −32.52706% | −33.59546% | +1.06841 | +22.04504% |
| First 71 targets | 20 | 13,575 | −23.71967% | −24.85039% | +1.13072 | +14.46381% |
| Last 71 targets | 20 | 13,575 | −24.55362% | −24.80345% | +0.24983 | +14.57263% |

The three absolute-shift bands partition the full mask. The larger
shifts coincided with greater attenuation. Each band also covers a
different physical part of the phantom. The two half-window checks
refit their trends separately and can share interpolation inputs at the
boundary. Their estimates need not average to the full-window result.

Across occupied slices, the modeled variance gain ranged from 0.63636 to
0.95656. Under independent Gaussian input noise, matching the mean and
variance of residual energy to a scaled chi-square model yielded 105.70
to 138.74 degrees of freedom, compared with 139 for identity processing.
These are model calculations. Spatial dependence, temporal autocorrelation,
drift beyond the fitted quadratic and measuring within a mask based on
frame 4 can affect the comparison. We made no inference about a population,
scanner certification, human brain activity or clinical utility.

## Independent arithmetic and replay

All 1,927,650 target-voxel pairs were checked. Direct native reads and
the identity interpolation matched every control value exactly. Identity
processing gave zero observed variance change, gain 1 and a moment ratio
of 139 on all occupied slices. The largest absolute discrepancies were

| Check | Maximum discrepancy |
| --- | ---: |
| Earlier native and timed mean DVARS | 8.89 × 10⁻¹⁶ or less |
| Monomial interpolation versus original timing operator | 1.82 × 10⁻¹² or less |
| Quadratic residuals versus separate least squares | 1.28 × 10⁻¹¹ or less |
| Gain versus singular-value reconstruction | 7.78 × 10⁻¹⁶ or less |
| Moment ratio versus singular-value reconstruction | 8.53 × 10⁻¹⁴ or less |

All met the prespecified limits. After the first calculation, we added
strict frame count checks and separated the direct matrix index placement
from the production kernel builder. A second run reproduced every
measurement, including the discrepancies. These are numerical checks
by the same project, without independent laboratory replication.

The [operator](../scripts/fmri_stability.py) accepts a reviewed native
4D NiBabel acquisition, fixed Boolean voxel mask, explicit timing
metadata, target time and Boolean source eligibility. Use it only
in the approved private workspace. It requires at most 256 source
frames, 32,768 masked voxels, 2.5 million masked source values, at
least 60 supported targets and shifts of at most half a TR. It stops
on insufficient support, nonpositive means, degenerate residuals,
ambiguous timing or failed numerical checks. It returns aggregates.
Do not publish private run summaries without authorization.

Run the [offline reproduction](../scripts/epi_stability.py) against the
existing verified water-phantom cache outside the checkout. The reference
environment was Linux, CPython 3.12.16, NumPy 2.2.6, SciPy 1.15.3 and
NiBabel 5.3.2 with one numerical thread. Peak resident memory was
166,308 KiB in the first execution and 165,512 KiB in the second.
No acquisition or network operation is part of the replay.

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 NUMEXPR_NUM_THREADS=1
python -B scripts/epi_stability.py "$PRIVATE_PHANTOM" --verify
CEREBRO_EPI_WATER_CACHE="$PRIVATE_PHANTOM" python -B -m unittest discover -s tests -p test_fmri_stability.py
```

Omit the environment variable to run generated controls and aggregate
checks only. Without `--verify` the runner prints aggregate JSON.
Exact reproduction includes software versions and floating-point
discrepancies, which can vary across platforms.

**Credit.** Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH,
[PLOS ONE 2016](https://doi.org/10.1371/journal.pone.0148393).
[OpenNeuro ds000172 v1.0.1](https://openneuro.org/datasets/ds000172/versions/1.0.1),
[release terms](https://github.com/OpenNeuroDatasets/ds000172/blob/db43ca0eb71060163c98c24d98f3f65c6145664d/README),
[PDDL 1.0](https://opendatacommons.org/licenses/pddl/1-0/).
We acknowledge OpenfMRI and NSF grant OCI-1131441 (R. Poldrack, PI).
