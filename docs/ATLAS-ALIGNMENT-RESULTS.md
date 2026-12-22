# Group maps of alpha EEG and fMRI

The regional maps have positive correlations in both cortical atlases. **This is a group-level observation.** In the separate [held-center prediction experiment](CONNECTOME-RESULTS.md), the EEG model had higher error than the training average at all four centers. Common anatomy and the difference between people are distinct sources of variation.

Open **Research laboratories → Group map alignment** at `/app/#research-labs/atlas-alignment`. Use the class filter to isolate matching bilateral regions or connections within one hemisphere. Click a point or move the connection slider with the keyboard to identify the two regions. The filters only change which points are visible.

## Results on the two published group maps

| Atlas | Connections | Raw r | Adjusted r | Adjusted r after one pair omitted | Central 95% of adjusted shuffles |
| --- | ---: | ---: | ---: | ---: | ---: |
| Desikan | 2,278 | 0.4363 | 0.4426 | 0.4070 to 0.4814 | −0.0626 to 0.0803 |
| Destrieux | 10,878 | 0.3670 | 0.4227 | 0.4088 to 0.4428 | −0.0285 to 0.0367 |

The [analysis plan](ATLAS-ALIGNMENT-PROTOCOL.md) was saved in commit `188b97d926c8a529f11356b3817586f0e3ec36bf` before computing these statistics. It was written after the original study and after inspecting the structure of the data. Desikan was the primary analysis. The same 72 participants provided the Destrieux comparison.

The 34 matching Desikan pairs have mean fMRI connectivity 0.4722. Other cross-hemisphere pairs have mean −0.0160. These large class differences motivated retaining the bilateral structure during shuffling. Within each of the 999,999 shuffles per atlas, we moved matching left and right regions together. Neither the raw nor the adjusted maps had an absolute shuffled correlation as large as observed. The plus-one fraction was 0.000001 in each case, the smallest value the design can resolve.

Region labels are not spatially exchangeable in general. The reference shuffles do not preserve anatomical distances or spatial autocorrelation. We cannot interpret these fractions as population significance tests. Edge counts are repeated measurements involving shared regions, not independent subjects. Adjustment removes additive endpoint effects and four connection classes. It does not control for distance, head motion, volume conduction or shared preprocessing. Results are specific to the published rounded group summaries.

## Reproduction

From the repository root, run the following commands on a machine with Node 20 or later, Python and NumPy.

```sh
node scripts/atlas-alignment.mjs > alignment.json
node --test tests/atlas-alignment.test.mjs
OPENBLAS_NUM_THREADS=1 python scripts/verify_atlas_alignment.py --full
python -m unittest discover -s tests -p 'test_atlas_alignment.py'
```

The Node command checks the map hashes, computes all shuffles and writes a standalone JSON report. The checked-in evidence module contains its data. The browser worker verifies the group maps and all 108 omissions across the two atlas selections, with 9,999 reference shuffles per selected atlas. Cancel interrupts the worker and no inputs leave the device. The Python command reads the checked-in evidence, solves the full indicator design by singular value decomposition, reconstructs the symmetric maps and independently implements the permutation sequence. Omit `--full` to check the first 9,999 shuffles.

For the direct projection, the class-centered edge values have incident sums that total zero in each hemisphere. Subtracting the sum of the two incident totals divided by the number of nodes minus two makes every incident sum zero while retaining zero class sums. The subtracted component belongs to the indicator design. Hence the residual equals the least-squares residual even though the design has redundant columns.

## Source and attribution

Wirsich et al., [simultaneous EEG and fMRI connectomes, Zenodo v1](https://doi.org/10.5281/zenodo.3905103), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Source article](https://doi.org/10.1016/j.neuroimage.2021.117864). The group averages, nuisance adjustment, omission comparisons and label-shuffle analysis are derived here.
