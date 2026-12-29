# What does a personal history predict about a withheld scan?

The combined forecast reduced mean squared error by **16.16%** against the
personal history mean for Desikan fMRI. The paired conditional 95% interval
was **12.14% to 20.84%**. Error was lower for 25 of 26 people, higher for
one and tied for none. The lower endpoint clears the prespecified zero
threshold for consistency within this replay.

The same rule had **no clear benefit over personal history for EEG** in
release order. In Desikan, the estimate was −1.25% with an interval from
−19.79% to 15.76%. Reversing the arrays changed the estimate to +25.30%.
A choice of order after seeing results would change the conclusion.

## Scope and information boundary

The [plan](STATE-REPLAY-PLAN.md) was
[published before generating these forecasts](https://github.com/alovladi007/CERBRO-OS/blob/e9dab37f1ea0c6d6ce12cdf2f20e2125de2e8eef/docs/STATE-REPLAY-PLAN.md).
Its SHA-256 is `f029ed62e4134440b53ee4d7154980d4e85ec5675e6f5ec960f109020464a008`.
This is an **exploratory retrospective replay**. Earlier analyses already
used this cohort. Array positions are available but timestamps and intervals
between sessions are unverified. The release cannot establish whether all
peer data existed before any one person's target scan.

The source is [Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), described in
[NeuroImage](https://doi.org/10.1016/j.neuroimage.2021.117864). We derived
new forecasts and aggregate errors from the full-duration connectivity
arrays. [Manifest](../scripts/connectome.lock.json) sizes and SHA-256
digests matched both archives. Each included all 26 people and all 75
sessions in the repeated 64-channel 3 T group. The other acquisition groups
provided 46 people with one session apiece, ineligible for this test.
The two atlases have matching person and session order. The four atlas and
signal combinations reuse the same 26 people.

We withheld one target per person from all calculations of personal and
peer references. The remaining 49 calibration scans support these forecasts.

| Forecast | Inputs for one person | Primary MSE | Gain of combined forecast, conditional 95% interval |
| --- | --- | ---: | ---: |
| Combined | (kH + P) / (k + 1) | 0.02781069 | — |
| History | Mean H over k personal calibration scans | 0.03317205 | 16.16% [12.14, 20.84] |
| Recent | Last calibration scan in release order | 0.04019014 | 30.80% [26.61, 34.48] |
| Peers | Mean P over the first calibration scan of each of the 25 other people | 0.03419630 | 18.67% [12.45, 24.45] |

Each signal predicts itself. The fMRI targets contain 2,278 Desikan edges
or 10,878 Destrieux edges. Each EEG target concatenates five equal-sized
imaginary-coherency bands, with 11,390 or 54,390 coordinates respectively.
We averaged squared errors over coordinates, then averaged over people.
Gain is one minus the ratio of combined to comparator mean squared errors.
A negative gain means worse performance than that comparator.

## Sensitivity to order and scale

All gains below are percentages. Intervals are conditional 95% percentiles
for the comparison with history. The other two columns compare the combined
forecast with each remaining baseline. Each row’s interval estimates for all
three baselines, absolute errors and counts are available in the
[aggregate evidence](../web/lib/state-replay.mjs) and the selected JSON export.

| Atlas | Signal | Scenario | Gain vs history [95%] | vs recent | vs peers |
| --- | --- | --- | ---: | ---: | ---: |
| Desikan | fMRI | Release order | 16.16 [12.14, 20.84] | 30.80 | 18.67 |
| Desikan | fMRI | Reverse order | 18.92 [15.96, 21.73] | 33.41 | 12.82 |
| Desikan | fMRI | Target × 0.90 | 20.87 [16.55, 25.73] | 36.66 | 17.61 |
| Desikan | fMRI | Target × 1.10 | 11.97 [8.15, 16.37] | 25.09 | 18.81 |
| Destrieux | fMRI | Release order | 16.41 [12.81, 20.54] | 30.95 | 17.50 |
| Destrieux | fMRI | Reverse order | 19.11 [16.38, 21.99] | 33.44 | 12.51 |
| Destrieux | fMRI | Target × 0.90 | 21.13 [17.32, 25.42] | 36.88 | 16.28 |
| Destrieux | fMRI | Target × 1.10 | 12.30 [8.89, 16.19] | 25.31 | 17.85 |
| Desikan | EEG | Release order | −1.25 [−19.79, 15.76] | 13.46 | 50.12 |
| Desikan | EEG | Reverse order | 25.30 [14.17, 33.02] | 38.04 | 36.74 |
| Desikan | EEG | Target × 0.90 | 10.84 [−11.49, 26.28] | 31.91 | 51.86 |
| Desikan | EEG | Target × 1.10 | −8.96 [−21.45, 5.53] | −3.52 | 45.17 |
| Destrieux | EEG | Release order | 1.08 [−14.68, 15.06] | 15.53 | 45.85 |
| Destrieux | EEG | Reverse order | 26.84 [18.14, 33.28] | 38.68 | 36.13 |
| Destrieux | EEG | Target × 0.90 | 11.19 [−6.64, 23.64] | 30.73 | 47.19 |
| Destrieux | EEG | Target × 1.10 | −5.72 [−17.42, 6.61] | 1.45 | 41.28 |

Reversal rebuilds the histories and peer references with the original first
entry withheld. Scaling changes only the withheld targets. Both scaling
scenarios are artificial, without clipping. These checks are descriptive
and unadjusted for multiple comparisons. They provide no new participants.

## Shifts in the original arrays

For each person we compared their withheld coordinate mean to their mean
over calibration scans. Values use the source scale for the corresponding
signal. Opposing changes can cancel when collapsing many coordinates. These
summaries cannot separate processing, measurement and physiological changes.

| Atlas | Signal | Mean signed shift | Mean absolute shift | Lower / tied / higher error than history |
| --- | --- | ---: | ---: | ---: |
| Desikan | fMRI | −0.00137565 | 0.01201028 | 25 / 0 / 1 |
| Destrieux | fMRI | −0.00071741 | 0.00844438 | 26 / 0 / 0 |
| Desikan | EEG | 0.00241991 | 0.00640245 | 11 / 0 / 15 |
| Destrieux | EEG | 0.00196953 | 0.00598362 | 11 / 0 / 15 |

We reused 10,000 draws of 26 people with replacement across every analysis
(NumPy PCG64 seed 3905106). Each draw recomputes ratios from paired mean
losses. Intervals use linear interpolation at percentiles 2.5 and 97.5.
The peer references are shared, so losses are dependent. These conditional
intervals hold forecasts fixed and omit uncertainty from rebuilding peer
references, changing acquisition groups or collecting new cohorts.

A prospective evaluation would require a frozen peer reference, dated
calibration records and a later, independently acquired scan per person.
This replay cannot validate hardware, establish a causal brain model,
simulate an individual, demonstrate cross-site transfer or guide care.

## Reproduce and verify

Use Python with NumPy 2.3.5 and SciPy 1.17.0. Set `STATE_REPLAY_DIR` to a
private directory outside the repository containing the two full-duration
ZIPs. The existing [fetcher](../scripts/connectome_resume.py) accepts
`python scripts/connectome_resume.py "$STATE_REPLAY_DIR" --full-only` for a
new, empty directory. The [runner](../scripts/state_replay.py) only reads
the archives. It verifies their pins and streams the repeated group. The
runner emits aggregate JSON by default. With `--module` it produces the
generated prefix of the shipped JavaScript file. The review adapter follows
that prefix.

```sh
export STATE_REPLAY_DIR=/absolute/private/path/to/connectomes
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 BLIS_NUM_THREADS=1
export NUMEXPR_NUM_THREADS=1 VECLIB_MAXIMUM_THREADS=1
python - <<'PY'
import os, subprocess, sys
from pathlib import Path
generated = subprocess.check_output([sys.executable, "scripts/state_replay.py",
                                     os.environ["STATE_REPLAY_DIR"], "--module"])
published = Path("web/lib/state-replay.mjs").read_bytes()
assert generated and published.startswith(generated)
PY
python -m unittest discover -s tests -p test_state_replay.py -v
node --test tests/state-replay.test.mjs
```

The [Python checks](../tests/test_state_replay.py) compare all scenarios
against scalar loops on generated arrays, perturb every withheld target
and check that forecasts stay identical, and test archive and input failures.
With `STATE_REPLAY_DIR` set, independent scalar loops also verify the
published primary comparison on the release. The [Node checks](../tests/state-replay.test.mjs)
bind the protocol, runner and source digests to the evidence, recompute all
48 gains, check the selection and export, and reject inconsistent rows.
Individual labels, features and forecasts stay outside the repository.
