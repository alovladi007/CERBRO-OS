// Exact UTF-8 aggregate, including the final newline in docs/IVYGAP-CONSISTENCY-RESULTS.json.
export const ivygapConsistencyText = `{
  "checks": {
    "countingRuleChecks": 8,
    "impossibleRegionalChecks": 2,
    "integerMergeChecks": 2624,
    "maximumDomain": 5
  },
  "codeSha256": "1295a2415976c4b82de847bc3f0ee6cc83427ad9bedc136b1b7aee35d7538eb3",
  "collection": "IvyGAP-Radiomics",
  "coverage": {
    "absent": 2,
    "paired": 31,
    "people": 37,
    "table": 29,
    "unpaired": 6
  },
  "descriptor": "10.1002/mp.14556",
  "digests": {
    "archive": "9a84f3f256877781b6641dc1f03262085104e6a268d17f69b8fb8f06f347564d",
    "table": "c6a982ff8f43e83baf23fad27e3ac873b216dda47ea77da5638d5bac9f468ea3"
  },
  "doi": "10.7937/9j41-7d44",
  "license": "CC BY 3.0",
  "limits": "New arithmetic audit of the same released measurements. Compatibility cannot identify the counting rule, confirm geometry, adjudicate segmentations or establish a clinical effect.",
  "method": {
    "assumptions": "Common domain including background. ET and NET form TC. TC and ED form WT.",
    "certificates": "Direct primal substitution or exact dual zero bound for every system.",
    "comparison": "WT Dice and Jaccard with binary union versus same-label intersections.",
    "precision": "Exact rational arithmetic with closed intervals of radius 0.000001.",
    "primary": "Count compatible with pooled same-label counting only.",
    "secondary": "Add Specificity to every region on complete support."
  },
  "policy": "https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/",
  "prior": {
    "aggregateReproduced": true,
    "amendment": "07dccd71ab490e3b2c75d778e3a62370f6986054",
    "failedIdentities": 29,
    "pairedContrast": "withheld",
    "protocol": "f5d80446337e8d466f9af8196b93954700dc24af",
    "stop": "6b0bdbb0ca884201f2e0ac0880a955da49516cf6",
    "wholeTumor": "withheld"
  },
  "protocol": "285522de994de0ca3725af55cbd8ecb98d87fd98",
  "released": "2023-04-23",
  "results": {
    "excluded": {
      "missing": 0,
      "nonpositive": 0,
      "zeroDice": 1
    },
    "primary": {
      "counts": {
        "binaryOnly": 0,
        "both": 0,
        "hierarchyFailure": 0,
        "localFailure": 0,
        "neither": 0,
        "pooledOnly": 28
      },
      "reachingAdditions": 28,
      "status": "reported",
      "support": 28
    },
    "specificity": {
      "constrained": {
        "counts": {
          "binaryOnly": 0,
          "both": 0,
          "hierarchyFailure": 0,
          "localFailure": 0,
          "neither": 0,
          "pooledOnly": 28
        },
        "reachingAdditions": 28,
        "status": "reported",
        "support": 28
      },
      "matchedPrimary": {
        "counts": {
          "binaryOnly": 0,
          "both": 0,
          "hierarchyFailure": 0,
          "localFailure": 0,
          "neither": 0,
          "pooledOnly": 28
        },
        "reachingAdditions": 28,
        "status": "reported",
        "support": 28
      },
      "missing": 0
    }
  },
  "runtime": {
    "implementation": "CPython",
    "numericalThreads": 1,
    "numpy": "2.3.5",
    "python": "3.12.16"
  },
  "schema": "cerebro-ivygap-consistency-v1",
  "source": "Pati, S., Verma, R., Akbari, H., Bilello, M., Hill, V.B., Sako, C., Correa, R., Beig, N., Venet, L., Thakur, S., Serai, P., Ha, S.M., Blake, G.D., Shinohara, R.T., Tiwari, P., Bakas, S. (2020). Data from the Multi-Institutional Paired Expert Segmentations and Radiomic Features of the Ivy GAP Dataset. The Cancer Imaging Archive.",
  "supportingSha256": {
    "IVYGAP-AGREEMENT-AMENDMENT.md": "ac3ebe973edc33709d3427ee263844384333ea653dbe006eea3cee0cabd92216",
    "IVYGAP-AGREEMENT-PLAN.md": "3ca56fb5750b922bda8e65abe5e71dcf90f64e90aa2eea1e82d7e3d6d47d9f6b",
    "IVYGAP-AGREEMENT-RESULTS.md": "f26b92075ece1279f7985ad6a71471a80e3a56bc042a8678229df64a17bbc886",
    "IVYGAP-AGREEMENT-STOP.md": "f5ae39408a15f6c56b3436c3288b1f67fa0d684e76de7b3ab497992bfb2a028b",
    "IVYGAP-CONSISTENCY-PLAN.md": "ebcac14c668881133bd13e13cc57202d13e43a297aed31f20fbce6904f479f79",
    "ivygap-agreement-evidence.mjs": "c24702c87b345935cd4576af38c3d38402d2d1b8aa44ab2e38ca85b93fb86dc6",
    "ivygap_agreement.py": "5a5b17c367e6b692c8144399ef0683883c29b7b884e43d2661b549d23ec66824"
  },
  "version": "2"
}
`;
