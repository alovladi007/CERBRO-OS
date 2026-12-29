# Is a person’s EEG diffusion map closer to their own fMRI map?

The advantage of pairing recordings from the same person was **inconclusive**. At the prespecified model time of 1, the distance was 0.277875 for the paired EEG and 0.278198 for another person’s EEG. The difference was **+0.000323** in total variation distance, with an approximate 95% interval of **−0.000110 to +0.000757**. All four acquisition groups had small positive differences. The interval still includes zero.

An average of **other people’s fMRI maps** was closer to the target fMRI, with distance 0.193278. Its distance minus the paired EEG distance was **−0.084597** (approximate 95% interval **−0.090123 to −0.079072**). The template benefits from using the target modality and averaging across people. This comparison asks whether EEG alone can outperform that particular reference. It cannot tell how much information EEG might add to a model that already uses the template.

## What the distances measure

We analyzed 121 simultaneous sessions from 72 participants across four acquisition groups. We averaged the available sessions within each person. For each of 68 starting parcels we compared two probability distributions across the 68 destinations after the same amount of simulated diffusion. A distance of 0.277875 means that an average of about 27.8% of the modeled probability mass would have to change destinations for those distributions to match. All times are dimensionless.

The [earlier group comparison](CIRCUIT-DIFFUSION-RESULTS.md) excluded the starting parcel and rescaled each distribution. Here we retain the full probability distribution, including mass at the starting parcel. The two scales answer different questions and should not be subtracted from one another.

| Group at time 1 | People | Ordered mismatches | Paired EEG | Other EEG | Peer fMRI | Other EEG minus paired | Peer fMRI minus paired |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 64 channels, 1.5 T | 16 | 240 | 0.276757 | 0.277170 | 0.218402 | +0.000414 | −0.058354 |
| 64 channels, 3 T | 26 | 650 | 0.293646 | 0.293984 | 0.156414 | +0.000338 | −0.137232 |
| 64 channels, 7 T | 9 | 72 | 0.267129 | 0.267215 | 0.198995 | +0.000086 | −0.068134 |
| 256 channels, 3 T | 21 | 420 | 0.273969 | 0.274425 | 0.199300 | +0.000456 | −0.074669 |
| Equal groups | 72 | 1,382 | 0.277875 | 0.278198 | 0.193278 | +0.000323 | −0.084597 |
| Equal people | 72 | 1,382 | 0.280839 | 0.281197 | 0.188020 | +0.000358 | −0.092819 |

Each person contributes once as a target. We averaged their distance to every other EEG graph within their group. For the fMRI comparison, we excluded the person, averaged their peers’ fMRI diffusion maps first, then measured distance to that single template. The 1,382 ordered comparisons share participants. Treating them as independent would misstate the precision.

For the uncertainty intervals we removed each person in turn from both sides of the comparison. We recomputed the remaining peer references and retained one-quarter weight per group. The [aggregate file](CIRCUIT-PAIRING-RESULTS.json) contains the four variance contributions and mean deletion estimates for each contrast. The intervals are conditional on these four groups, processing choices and available sessions. No adjustment was made for multiple comparisons or earlier work with the same recordings.

## Sensitivity to model time

| Time | Paired EEG | Other EEG | Peer fMRI | Other EEG minus paired | Peer fMRI minus paired |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0 | 0 | 0 | 0 | 0 |
| 0.25 | 0.118147 | 0.118256 | 0.082395 | +0.000109 | −0.035752 |
| **1** | **0.277875** | **0.278198** | **0.193278** | **+0.000323** | **−0.084597** |
| 4 | 0.224399 | 0.225143 | 0.163156 | +0.000744 | −0.061243 |
| 16 | 0.140173 | 0.141246 | 0.098895 | +0.001072 | −0.041279 |

At time zero the distribution is exactly the same starting parcel for every graph. Differences at later times are descriptive. The primary time was fixed before these calculations. Functional connectivity, shared processing, motion and measurement differences can influence these results. These walks do not establish anatomical pathways, neural transmission speeds, treatment effects or the identity of any participant. The reuse of previously studied people precludes a claim of independent replication.

## Reproduction and attribution

We published the [analysis plan](https://github.com/alovladi007/CERBRO-OS/commit/71c2fa82178a7a2873b876f4a23be8463b3af06d) and [calculation and tests](https://github.com/alovladi007/CERBRO-OS/commit/b937506f870e1ba735b7a95be4a3198db26fc4da) before reading any individual diffusion results. The source is Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [publication](https://doi.org/10.1016/j.neuroimage.2021.117864). This new analysis uses the scrubbed full-duration Desikan estimates, alpha cohi EEG and paired fMRI. It transforms the released edge weights into nonnegative diffusion models and reports group contrasts only.

Use the [pinned dependencies](CIRCUIT-PAIRING-PLAN.md) on Linux with CPython 3.12.16, NumPy 2.3.5 and SciPy 1.17.0. Set `PRIVATE` to the canonical absolute path of an owner-only, authorized archive directory outside the repository. Use a fresh private output directory. The operator reads the original archive in place, verifies all 121 paired sessions with two readers and checks the archive before and after calculation. No data downloads are performed.

```sh
set -eu
umask 077
out=$(mktemp -d)
method=719837c68791dfe53e641c6de90572bdd610fd2a819dd0d9f59ddc53e14ec351
test "$(python -I -B scripts/circuit_pairing.py lock)" = "$method"
python -I -B -m unittest discover -s tests -p 'test_circuit_pairing*.py'
for run in 1 2
do
  python -I -B scripts/circuit_pairing.py audit "$PRIVATE" --code-sha256 "$method" > "$out/$run.json"
done
cmp "$out/1.json" "$out/2.json"
cmp "$out/1.json" docs/CIRCUIT-PAIRING-RESULTS.json
node --test tests/circuit-pairing.test.mjs
```

Both processes produced 13,564 identical bytes, SHA-256 `38033471f01b37164f2bb8b837153234fd135395d6fa0503af0fc3c1d0e064c7`. Measured CPU times were 4.23 and 5.61 seconds. The larger process peak was 92,068 KiB. This cost covers only these paired diffusion calculations. Two executions on one host check reproducibility within that environment.

No isolated parcels were present in any of the 144 graphs. The maximum absolute disagreement between the Poisson series and the independent symmetric eigensolution was below 2.0 × 10⁻¹⁵. Column mass error was below 2.0 × 10⁻¹⁵. Independent calculations of all pairwise distances and explicitly excluded peer templates differed by less than 1.9 × 10⁻¹⁵. These checks address implementation error. They give no assurance of generalization to a new cohort.
