# Similar glioblastoma volumes can still mark different tissue

For enhancing tumor, the two expert-approved workflows lost an average **30.70 points** of overlap on a 100-point Dice scale among 28 evaluable people. The difference in volumes alone required a loss of 16.66 points even if each smaller mask lay entirely inside the larger one. The remaining **14.04 points** were spatial disagreement beyond that minimum (95% person bootstrap interval 10.87 to 17.88). This is an absolute difference on the Dice scale. It does not measure physical distance or identify which delineation was better.

**The whole-tumor result and paired comparison are withheld.** All 29 whole-tumor rows failed a consistency check. Other fields in the export cannot establish why. We recorded the stop before calculating the effects, then published an amendment allowing a separate analysis of regions that passed both the original and additional checks. There is no replacement whole-tumor endpoint.

## How much of the loss was unavoidable from volumes alone?

The public SRI table contains 29 people from a frame of 31 with paired segmentations. Two have no table row. Six of the 37 people in the collection have no paired segmentation. Zero-Dice observations are counted separately because the required ratio cannot be verified from precision and sensitivity at zero overlap. These exclusions can favor higher agreement. The rows below refer to overlapping groups of people.

| Region | Valid of 31 | Zero Dice | Mean Dice × 100 | Mean loss | Minimum from volume | Remaining loss (95% interval) | Full 31-pair bounds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Enhancing tumor, primary | 28 | 1 | 69.30 | 30.70 | 16.66 | 14.04 (10.87–17.88) | 12.69–22.36 |
| Nonenhancing tumor | 28 | 1 | 68.17 | 31.83 | 14.36 | 17.47 (12.48–23.65) | 15.78–25.46 |
| Edema | 29 | 0 | 66.17 | 33.83 | 13.49 | 20.34 (17.10–23.71) | 19.03–25.48 |
| Tumor core | 28 | 1 | 83.38 | 16.62 | 10.26 | 6.36 (4.90–7.91) | 5.74–15.42 |
| Whole tumor | 0 | 0 | Withheld | Withheld | Withheld | 29 failed identities | Withheld |

Losses are percentage points of Dice overlap. Within each row, the same people contribute equally to each mean. The intervals resample those people 10,000 times with replacement. The final column instead asks how much the mean could change if the missing contributions each ranged from 0 to 100 points. These bounds include absent and zero-overlap rows. They do not cover the six people lacking paired segmentations, systematic error, different readers or a new population.

## When estimates of volume were close

Define close as a difference no larger than 10% of the pair's mean volume. Define low overlap as Dice below 0.80. These are illustrative measurement criteria with no clinical interpretation. Both denominators matter.

| Region | Both conditions among all valid pairs | Low overlap among volume-close pairs | Wilson 95% interval among close pairs |
| --- | ---: | ---: | ---: |
| Enhancing tumor | 3/28 | 3/4 | 30.06–95.44% |
| Nonenhancing tumor | 2/28 | 2/9 | 6.32–54.74% |
| Edema | 4/29 | 4/5 | 37.55–96.38% |
| Tumor core | 0/28 | 0/11 | 0–25.88% |

The enhancing-tumor subset has just four close-volume pairs. Its rate is weakly determined. Even zero cases meeting both criteria in tumor core leaves substantial uncertainty. The [aggregate](../web/lib/ivygap-agreement-evidence.mjs) also includes intervals for the all-valid denominators.

## Study record and limits

| Decision | Published commit |
| --- | --- |
| [Analysis plan](IVYGAP-AGREEMENT-PLAN.md) | `f5d80446337e8d466f9af8196b93954700dc24af` |
| [Documented stop](IVYGAP-AGREEMENT-STOP.md) | `6b0bdbb0ca884201f2e0ac0880a955da49516cf6` |
| [Region-specific verification amendment](IVYGAP-AGREEMENT-AMENDMENT.md) | `07dccd71ab490e3b2c75d778e3a62370f6986054` |

Each retained measurement passed the original identities and independent arithmetic checks using Jaccard, signed volume similarity, overlap and the two reported error complements. None required rounding correction. The added checks use the same export and cannot verify the source masks. We used only released measurements. No MRI or mask was read, resegmented or resampled. Registration into SRI, initial atlas choice, preprocessing, segmentation and expert review may all contribute to disagreement. Differences within people cannot establish observer skill, scan reproducibility, tumor growth, clinical utility or generalizability. The amendment was informed by the validation failure. The original planned comparison remains unanswered.

## Local verification

Use CPython 3.12 and NumPy 2.3.5. Place the public **Radiomic Features and Reproducibility Evaluation on SRI data** ZIP, linked in the [plan](IVYGAP-AGREEMENT-PLAN.md), in private storage outside this repository. Use directory mode 0700 and file mode 0600. The [operator](../scripts/ivygap_agreement.py) checks the archive and exact CSV member against local SHA-256 commitments before parsing. It performs no downloads, writes no extracted files and emits aggregate JSON only. Never supply original scans, participant metadata or other collections.

```sh
umask 077
export CEREBRO_IVYGAP_ZIP=/private/location/SRI.zip
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
python scripts/ivygap_agreement.py "$CEREBRO_IVYGAP_ZIP"
python tests/test_ivygap_agreement.py -v
node --test tests/ivygap-agreement.test.mjs
```

The optional Python replay requires the private ZIP. It compares the complete report to the public aggregate. The browser checks counts, identities, bounds, intervals and the compact JSON export SHA-256 `0f71a5f67e04abd4910a5b20d9dd75482967385f0aa42275f4e2cb2d5972cc4f`. Reproducing the bootstrap needs the private input. The exported JSON contains no observations or person keys.

## Attribution

Pati, S., Verma, R., Akbari, H., Bilello, M., Hill, V.B., Sako, C., Correa, R., Beig, N., Venet, L., Thakur, S., Serai, P., Ha, S.M., Blake, G.D., Shinohara, R.T., Tiwari, P., Bakas, S. (2020). Data from the Multi-Institutional Paired Expert Segmentations and Radiomic Features of the Ivy GAP Dataset. The Cancer Imaging Archive. [DOI 10.7937/9j41-7d44](https://doi.org/10.7937/9j41-7d44). [IvyGAP-Radiomics v2](https://www.cancerimagingarchive.net/analysis-result/ivygap-radiomics/), updated April 23, 2023. [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). [TCIA privacy and use requirements](https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/). [Source methods](https://doi.org/10.1002/mp.14556). This work derives new aggregate loss components, intervals, bounds and validation diagnostics from the public table.
