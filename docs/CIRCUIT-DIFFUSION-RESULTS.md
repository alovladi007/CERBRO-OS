# What happens to a unit of mass on two functional networks?

The named regions of the group EEG and fMRI maps gave slightly more similar distributions than a reference that scrambled their names. The distributions still differed substantially. In the primary 68-region comparison at model time 1, the mean distance was **0.46568**, compared with a shuffled median of **0.48309**. A distance of 0.46568 means one would have to move about 46.6% of the probability outside the source parcel on average to make the two conditional distributions match. It is a difference between mathematical models of two group maps.

Open **Research labs → Multimodal brain research → Simulate network diffusion**. Choose a parcellation, starting region and time. The bars represent probabilities on the full graph. The distance first excludes the starting region, then rescales each remaining distribution to sum to one. The table below averages across every possible starting region. An individual selection can give a different answer.

## Matched regions

| Atlas | Model time | Mean alpha EEG mass at source | Mean fMRI mass at source | Mean distance outside source |
| --- | ---: | ---: | ---: | ---: |
| Desikan | 0 | 1 | 1 | Undefined |
| Desikan | 0.25 | 0.77921 | 0.78024 | 0.55257 |
| Desikan | 1 | 0.37192 | 0.38061 | 0.46568 |
| Desikan | 4 | 0.03180 | 0.04532 | 0.23356 |
| Desikan | 16 | 0.01471 | 0.01533 | 0.10864 |
| Destrieux | 0 | 1 | 1 | Undefined |
| Destrieux | 0.25 | 0.77899 | 0.77945 | 0.56301 |
| Destrieux | 1 | 0.36972 | 0.37373 | 0.47813 |
| Destrieux | 4 | 0.02450 | 0.03100 | 0.25226 |
| Destrieux | 16 | 0.00676 | 0.00707 | 0.13204 |

The [plan](CIRCUIT-DIFFUSION-PLAN.md) fixes a dimensionless random walk and gives every starting parcel equal weight. Time 1 means one jump in expectation. The process can stay at the source or return there. With more jumps the walk spreads across the network and becomes less sensitive to its starting position. Time here has no conversion to seconds. Regions have different sizes.

## Reference at model time 1

| Atlas | Named | 2.5th percentile | Shuffled median | 97.5th percentile | Median minus named |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desikan | 0.46568 | 0.47884 | 0.48309 | 0.48668 | 0.01741 |
| Destrieux | 0.47813 | 0.49259 | 0.49467 | 0.49646 | 0.01654 |

Each row used 999 prespecified permutations. Shuffling both endpoints of the EEG map preserved the left and right homologue pairs. It also broke spatial structure, so the reference cannot establish statistical significance or a population confidence interval. Destrieux used the same people as Desikan. The source graph construction matters. All 2,278 and 10,878 EEG edges were positive, while only 1,073 and 5,015 fMRI edges survived clipping. Setting nonpositive weights to zero and normalizing by degree can change the apparent agreement.

The inputs are rounded group averages from 121 simultaneous EEG and fMRI sessions in 72 people at four centers. Data and attribution are from Wirsich et al., [Zenodo v1](https://doi.org/10.5281/zenodo.3905103), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864). We averaged, clipped, normalized, simulated and summarized the published connectivity maps. The source recordings give no direct observations of this simulated flow. The [individual prediction study](CONNECTOME-RESULTS.md) still favors the simple baseline. Neither the simulation nor the label reference predicts a person's neural activity.

## Replay and verification

The [plan commit](https://github.com/alovladi007/CERBRO-OS/commit/11e57790d7db917c3b0b80608a7c07319777afd9) preceded calculation. The [implementation](https://github.com/alovladi007/CERBRO-OS/commit/d235222b04a04a0672b9660b8eeabee631175550) and [verification record](CIRCUIT-DIFFUSION-VERIFICATION.json) describe the two solvers. Run with Node 24.24.0, Python 3.12 and NumPy 2.2.6.

```sh
set -eu
tmp=$(mktemp -d)
node scripts/circuit-diffusion.mjs > "$tmp/full.json"
python3 -I -B scripts/circuit_diffusion_verify.py "$tmp/full.json" > "$tmp/verified.json"
node --test tests/circuit-diffusion.test.mjs
python3 -I -B -m unittest discover -s tests -p test_circuit_diffusion.py
```

The JavaScript Poisson expansion and the independent NumPy eigensolution agreed within 2.45 × 10⁻¹⁵ over all checks, inside the 10⁻¹⁰ limit. The verifier checked 265,280 probabilities and 1,998 shuffle distances, totals, means, quantiles and composition in time. The omitted Poisson tail is below 8.82 × 10⁻⁴³. The first development pass divided each contribution before summing, which put the mean at time zero a few parts in 10¹⁵ away from one. Summing before dividing makes that mean exact. All probability vectors and shuffle distances remained byte-equivalent as JSON arrays. Two fresh runs of the final code yielded byte-identical full output and verifier receipts here. Floating-point discrepancies on other supported runtimes should be assessed against the numerical tolerance.

Full Node output SHA-256 is `149ac368e614efa9675878659f2695abcf7e54cf7c815fb11c1ae6ffc09f22b0`. The verification record SHA-256 is `554fb86485e62345bc58f0607714b3dd04d496bccc49788eadd0fff35c6dc9ff`.
