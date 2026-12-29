// Exact aggregate bytes, including the final newline of each published report.
export const indexReportText = `{
  "schema": "cerebro-aneurysm-index-v1",
  "plan": "1dd718828b5736c2336b2a65c39e4cd91d5b5aee",
  "planSha256": "8e9cfef405e0950e003a0a378fc2f0e0f76744068c893b8bb837ea625a162895",
  "dataset": "ds003949",
  "release": "1.0.1",
  "doi": "10.18112/openneuro.ds003949.v1.0.1",
  "credit": "Di Noto et al., Lausanne University Hospital, 10.1007/s12021-022-09597-0",
  "license": "CC0",
  "revision": "896b8846d899acee68c0246cc987ca96e77267d4",
  "assignmentRevision": "5ecdf6e5b9a811e4ec7472c210dada42e60cc3dc",
  "manifestSha256": {
    "git": "cb6a8fe3f7567b5d4264651bcd8c6cebecbda67b2fe0cec36572b4d9d67d0cac",
    "masks": "e19205c8610008cac521a0565dfb84cd90a4e39ab56dd1575aa4d7ecdd3c8b50",
    "metrics": "bf830a39568034c25d0e5a7d21d2b923efd134c6216b782b435865edd99fe658"
  },
  "codeSha256": {
    "aneurysm_source.py": "b60d0d7efdf5b5b5fb3b7077d99f79f81da9158e34874fe2da98b4bce1adeab2",
    "aneurysm_metrics.py": "a0738794d70c51d56c312ad32a3ad9f792799ad78321519481d5c672e199588b",
    "aneurysm_masks.py": "6c67d8ca81bd77b96e1df1f06c8f278b6bf36f66d283363cd94738cdc58be9ee",
    "aneurysm_index.py": "f63c7bc452afb2862363c96ce968fa4b2d1d56b30701531fb7810f25cba24c26",
    "aneurysm_grid.mjs": "aba5e52027978867df02ff7cc528b194e923298a3b5bf434c696e9d8057576cd",
    "lesion-masks.mjs": "fc6c5ea9d2501761318f57ed697f8cb7aa3a5b076b44cbac7052507bd09f5078"
  },
  "versions": {
    "python": "3.12.16",
    "numpy": "2.2.6",
    "nibabel": "5.3.2",
    "node": "v24.24.0"
  },
  "assignment": "unverified",
  "inventory": {
    "identifiers": 284,
    "sessions": 296,
    "maskIdentifiers": 156,
    "maskSessions": 167,
    "masks": 198,
    "maskBytes": 20947315,
    "repeatIdentifiers": 10,
    "selectedMetricFiles": 40
  },
  "repeatRegistration": {
    "status": "measured",
    "pairs": 10,
    "offDiagonalPairs": 90,
    "stages": {
      "mni2struct": {
        "within": 0.2,
        "between": 0.3851851851851852,
        "betweenMinusWithin": 0.18518518518518517
      },
      "struct2tof": {
        "within": 0.3,
        "between": 0.37407407407407406,
        "betweenMinusWithin": 0.07407407407407407
      }
    },
    "combined": {
      "within": 0.25,
      "between": 0.37962962962962965,
      "betweenMinusWithin": 0.12962962962962965
    },
    "exactTail": {
      "permutations": 3628800,
      "noLarger": 46942,
      "fraction": 0.012935956790123456
    }
  },
  "maskAudit": {
    "status": "withheld",
    "eligibleMasks": 0,
    "failedMaskReasons": {
      "extensions": 151,
      "units": 47
    },
    "foregroundEncodings": {},
    "visitsPassing": 0,
    "visitsWithMismatchedGrids": 0,
    "identifiersPassing": 0,
    "checks": {
      "checkedCrops": 0,
      "unsupportedCrops": 0,
      "shiftedPairs": 0,
      "rejectedAffineControls": 0,
      "maxBrowserScoreDiscrepancy": null
    },
    "plannedBootstrapDrawsPerGroup": 10000,
    "completedBootstrapGroups": 0,
    "groups": {
      "primary": {
        "expectedIdentifiers": 104,
        "identifiers": 0,
        "visits": 0,
        "masks": 0,
        "directions": 0,
        "status": "withheld"
      },
      "replication": {
        "expectedIdentifiers": 52,
        "identifiers": 0,
        "visits": 0,
        "masks": 0,
        "directions": 0,
        "status": "withheld"
      },
      "unknown": {
        "expectedIdentifiers": 156,
        "identifiers": 0,
        "visits": 0,
        "masks": 0,
        "directions": 0,
        "status": "withheld"
      }
    },
    "repeatVolume": {
      "pairs": 0,
      "medianAbsoluteRelativeChange": null
    }
  },
  "verifiedInputs": 242,
  "inputsSha256": "45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15"
}
`;
export const extensionReportText = `{
  "schema": "cerebro-aneurysm-extensions-v1",
  "plan": "f218adc9c0c2936b031fbf6cafafe7e46b288933",
  "planSha256": "6b2908871aa45d6426df8d9e8d9dfc84d7ad69349582494fc2dfe5feb20bfa26",
  "originalReportSha256": "00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172",
  "dataset": "ds003949",
  "release": "1.0.1",
  "license": "CC0",
  "credit": "Di Noto et al., Lausanne University Hospital, 10.1007/s12021-022-09597-0",
  "inputsSha256": "45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15",
  "versions": {
    "python": "3.12.16",
    "numpy": "2.2.6",
    "nibabel": "5.3.2",
    "node": "v24.24.0"
  },
  "codeSha256": {
    "aneurysm_source.py": "b60d0d7efdf5b5b5fb3b7077d99f79f81da9158e34874fe2da98b4bce1adeab2",
    "aneurysm_metrics.py": "a0738794d70c51d56c312ad32a3ad9f792799ad78321519481d5c672e199588b",
    "aneurysm_masks.py": "6c67d8ca81bd77b96e1df1f06c8f278b6bf36f66d283363cd94738cdc58be9ee",
    "aneurysm_index.py": "f63c7bc452afb2862363c96ce968fa4b2d1d56b30701531fb7810f25cba24c26",
    "aneurysm_grid.mjs": "aba5e52027978867df02ff7cc528b194e923298a3b5bf434c696e9d8057576cd",
    "lesion-masks.mjs": "fc6c5ea9d2501761318f57ed697f8cb7aa3a5b076b44cbac7052507bd09f5078",
    "aneurysm_extensions.py": "bca35ca59f42ea1b61c58af45c5bed654bef01132fc365ecdc352e33710f00cc"
  },
  "methodAssignment": "unknown",
  "coverageFloors": {
    "primary": 50,
    "replication": 25,
    "masks": 100
  },
  "headers": {
    "objects": 198,
    "candidates": 151,
    "excludedNoUnits": 47,
    "framedBlocks": 151
  },
  "checks": {
    "checkedCrops": 151,
    "unsupportedCrops": 0,
    "shiftedPairs": 906,
    "rejectedAffineControls": 453,
    "maxBrowserScoreDiscrepancy": 0.0
  },
  "candidateExclusions": {},
  "status": "measured",
  "bootstrapDrawsPerGroup": 10000,
  "groups": {
    "primary": {
      "expectedIdentifiers": 104,
      "identifiers": 77,
      "visits": 85,
      "masks": 100,
      "directions": 600,
      "status": "measured",
      "means": {
        "ceiling": 0.9999943716511324,
        "dice": 0.8677856161651594,
        "gap": 0.1322087554859734,
        "jaccard": 0.7725144636141791,
        "clipped": 0.00018037518037518038,
        "iStepMm": 0.3995451163419913,
        "jStepMm": 0.3995451163419913,
        "kStepMm": 0.6436147147958929
      },
      "gap95": [
        0.12008613679060169,
        0.14449109155498935
      ]
    },
    "replication": {
      "expectedIdentifiers": 52,
      "identifiers": 41,
      "visits": 44,
      "masks": 50,
      "directions": 300,
      "status": "measured",
      "means": {
        "ceiling": 1.0,
        "dice": 0.8501038591586269,
        "gap": 0.14989614084137334,
        "jaccard": 0.7476260510185886,
        "clipped": 0.0,
        "iStepMm": 0.40658346036585363,
        "jStepMm": 0.40658346036585363,
        "kStepMm": 0.6189022398576504
      },
      "gap95": [
        0.12984537125339177,
        0.17209406447314143
      ]
    }
  }
}
`;
