# Validation stop for IvyGAP paired measurements

The [original plan](IVYGAP-AGREEMENT-PLAN.md) at `f5d80446337e8d466f9af8196b93954700dc24af` required consistent overlap and volume identities before publishing estimates. Verification stopped on the whole-tumor (WT) fields of the public SRI segmentation-statistics CSV. No mean effects, bootstrap intervals or cutoff rates were calculated before documenting this stop.

The archive and CSV matched both locked SHA-256 digests. The CSV has 29 distinct subject keys, 29 complete-width rows and no summary row. TCIA describes 31 paired cases among 37. Two paired cases have no row here. No reason for those omissions is inferred.

| Region | All identities passed at positive Dice | Zero Dice | Identity failure |
| --- | ---: | ---: | ---: |
| Enhancing tumor | 28 | 1 | 0 |
| Whole tumor | 0 | 0 | 29 |
| Nonenhancing tumor | 28 | 1 | 0 |
| Edema | 29 | 0 | 0 |
| Tumor core | 28 | 1 | 0 |

All 29 WT rows violate D = 2PS/(P+S) by more than the prespecified 0.0001 tolerance. Here D is the reported Dice, P precision and S sensitivity. In all 29, D agrees with 2J/(1+J) from Jaccard J. The volume difference |P−S|/(P+S) also agrees with half the absolute signed volume similarity.

To diagnose the failure, I checked other WT field relationships after the stop. In all 29 rows, the reported overlap agrees with one minus false negative error. The harmonic mean of the complements of false positive and false negative error agrees with D. D is at most 2PS/(P+S) within tolerance in every WT row. These observations do not identify how the fields were computed, establish a transcription error or justify substituting a field. They were known before any amendment.

**Withheld** — WT decomposition and all WT cutoff rates, plus the paired ET minus WT contrast, its matched component means, intervals and bounds. No estimate or substituted metric for those endpoints will be reported. The other regions require an explicit amendment before estimating their original endpoints.

## Attribution

This validation check uses [TCIA IvyGAP-Radiomics v2](https://www.cancerimagingarchive.net/analysis-result/ivygap-radiomics/) under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) and the [TCIA usage policy](https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/). Pati, S., Verma, R., Akbari, H., Bilello, M., Hill, V.B., Sako, C., Correa, R., Beig, N., Venet, L., Thakur, S., Serai, P., Ha, S.M., Blake, G.D., Shinohara, R.T., Tiwari, P., Bakas, S. (2020). Data from the Multi-Institutional Paired Expert Segmentations and Radiomic Features of the Ivy GAP Dataset. The Cancer Imaging Archive. [DOI 10.7937/9j41-7d44](https://doi.org/10.7937/9j41-7d44).
