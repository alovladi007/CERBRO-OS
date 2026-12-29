// Exact UTF-8 payload of docs/EPI-WATER-PHANTOM-RESULTS.json, including its final newline.
export const epiReportText = `{
  "schema": "cerbro-epi-water-phantom-v1",
  "protocolCommit": "61f2ca8fb5b5cedab9b323087f7d554eabdec529",
  "planSha256": "88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881",
  "dataset": "ds000172",
  "release": "1.0.1",
  "sourceCommit": "db43ca0eb71060163c98c24d98f3f65c6145664d",
  "credit": "Hsu et al. 2016, OpenfMRI, NSF OCI-1131441",
  "license": "PDDL 1.0",
  "gitAnnexMd5": "c41caa1ba8c3ccb1ec5e23f24d86f44b",
  "files": {
    "README": {
      "bytes": 1371,
      "sha256": "d9482f745b4df5d79e55629b0eadb29cc038826e7788f27b535eb455498a997c"
    },
    "dataset_description.json": {
      "bytes": 910,
      "sha256": "e75b56ffacded868a851860951c3159d5a53551dc8fc3b52a92ec12064b68dbf"
    },
    "task-rest_bold.json": {
      "bytes": 507,
      "sha256": "9968e0bae1c3358ac880ebb43d521aaca5ef37a3b08dd8abccc5388b20044b74"
    },
    "sub-phantom02/func/sub-phantom02_task-rest_acq-voxelsize555_bold.json": {
      "bytes": 897,
      "sha256": "9bf8f3b76ac30ddebe6edb94af90de462b1371e1b912095be22979a2987a8784"
    },
    "sub-phantom02/func/sub-phantom02_task-rest_acq-voxelsize555_bold.nii.gz": {
      "bytes": 14973738,
      "sha256": "d22a5460c5344baaf347cbbafa47f9c3399d8a5230570dd50ace6ec19790d0b3"
    }
  },
  "codeSha256": {
    "fmri_motion_qc.py": "7461a8d972d2b9eed55f2a6652dc70f1c85c3367e6e8046b71b1315b9a47e63f",
    "fmri_realign.py": "558d96342a6b46d086dfebc38c6e5d670710f41c7bfc0ce02fa6a53945fa9b71",
    "fmri_slice_timing.py": "7ab93e352678a8df38131c526b5e06955947ad225fbe2d58e40fae7e5e76d6b4",
    "epi_water_phantom.py": "9dc0849fdb8634f969548f9c647df7ac12b1d634b65d98834329d2a985d3fd22",
    "epi_water_source.py": "bed17e3a71e1b66c08a1621137bba96d173f21c5940884d962c8bc6a5ca6343f"
  },
  "versions": {
    "python": "3.12.16",
    "numpy": "2.2.6",
    "scipy": "1.15.3",
    "nibabel": "5.3.2"
  },
  "geometry": {
    "shape": [
      64,
      64,
      24,
      150
    ],
    "voxelMm": [
      5.0,
      5.0,
      5.0
    ],
    "trSeconds": 3.0,
    "fieldTesla": 3,
    "sliceAxisInHeader": null,
    "sliceCode": 0
  },
  "mask": {
    "threshold": 846.5,
    "componentVoxels": 17375,
    "fitMaskVoxels": 17204,
    "sectorVoxels": [
      1676,
      1786,
      1624,
      1708,
      1691,
      1794,
      1608,
      1688
    ]
  },
  "nativeQc": {
    "voxels": 13575,
    "differences": 149,
    "meanIntensity": 2886.417967341928,
    "meanDvars": 4.212800538710301,
    "maxMeanError": 0.0,
    "maxDvarsError": 0.0
  },
  "timing": {
    "missingExplicitDirectionRejected": true,
    "resolved": "k",
    "slices": 24,
    "targetSeconds": 1.5,
    "reversedOrder": "sensitivity only"
  },
  "nativeOrders": {
    "k": {
      "attrition": {
        "inputFrames": 150,
        "sourceRejected": 4,
        "extraGuard": 0,
        "edge": 2,
        "unsupported": 2,
        "retained": 142
      },
      "probes": 10224,
      "maxProbeError": 1.3642420526593924e-12,
      "pairedDifferences": 141,
      "meanDvarsUnshiftedAndTimed": [
        4.219518036005164,
        3.275409023514174
      ],
      "sectorRmsShift": [
        0.35866021624424305,
        0.3459915579972028,
        0.25882996250294005,
        0.2652988689500455,
        0.27434009887143124,
        0.258459862632319,
        0.22081127027705327,
        0.2128133925698728
      ]
    },
    "k-": {
      "attrition": {
        "inputFrames": 150,
        "sourceRejected": 4,
        "extraGuard": 0,
        "edge": 2,
        "unsupported": 2,
        "retained": 142
      },
      "probes": 10224,
      "maxProbeError": 1.3642420526593924e-12,
      "pairedDifferences": 141,
      "meanDvarsUnshiftedAndTimed": [
        4.219518036005164,
        3.2728909143280305
      ],
      "sectorRmsShift": [
        0.3319313660146596,
        0.3194899761264507,
        0.2446584072742072,
        0.25399450357525744,
        0.3192494744006773,
        0.3005296519332403,
        0.24937214489019838,
        0.2446109938142496
      ]
    }
  },
  "realignment": {
    "status": "fitted",
    "referenceIndex": 4,
    "maxTranslationMm": 6.0,
    "maxRotationRad": 0.1,
    "minCorrelation": 0.9,
    "censor": {
      "radiusMm": 50.0,
      "fdLimitMm": 0.5,
      "differences": 149,
      "medianFdMm": 0.016873837744022006,
      "p95FdMm": 0.032165092289639534,
      "maxFdMm": 0.05078545187057962,
      "maxFdError": 6.938893903907228e-18,
      "initialDiscard": 4,
      "additionalRejected": 0,
      "retained": 146,
      "referenceKept": true
    },
    "fitVoxels": 2048,
    "minFittedCorrelation": 0.9999823219815072,
    "maxAbsTranslationMm": 0.031264000965740134,
    "maxAbsRotationRad": 0.0002648367419869281,
    "commonVoxels": [
      1676,
      1786,
      1624,
      1708,
      1691,
      1794,
      1608,
      1688
    ],
    "orders": {
      "k": {
        "attrition": {
          "inputFrames": 150,
          "sourceRejected": 4,
          "extraGuard": 0,
          "edge": 2,
          "unsupported": 2,
          "retained": 142
        },
        "maxUnshiftedError": 0.0,
        "pairedDifferences": 141,
        "meanDvarsUnshiftedAndTimed": [
          4.196831065028719,
          3.262565392383476
        ],
        "sectorRmsShift": [
          0.35870717802648244,
          0.3459944834453269,
          0.2589940651771003,
          0.26541707398838416,
          0.27426507873331957,
          0.25839899252878396,
          0.2208622786288974,
          0.2128675555504519
        ],
        "correlations": {
          "edges": 28,
          "residualDf": 134,
          "condition": 5.245695868306737,
          "maxIndependentCorrelationError": 1.9911849946652183e-13,
          "meanAbsoluteChange": 0.01701738960021775,
          "maxAbsoluteChange": 0.050330708692856496
        },
        "status": "checked"
      },
      "k-": {
        "attrition": {
          "inputFrames": 150,
          "sourceRejected": 4,
          "extraGuard": 0,
          "edge": 2,
          "unsupported": 2,
          "retained": 142
        },
        "maxUnshiftedError": 0.0,
        "pairedDifferences": 141,
        "meanDvarsUnshiftedAndTimed": [
          4.196831065028719,
          3.2579113105775876
        ],
        "sectorRmsShift": [
          0.3319377752938285,
          0.3194835379011382,
          0.24476469472513843,
          0.2540798573404175,
          0.3191846793649376,
          0.30046071187070256,
          0.2494651719753974,
          0.24467581442609304
        ],
        "correlations": {
          "edges": 28,
          "residualDf": 134,
          "condition": 5.245695868306737,
          "maxIndependentCorrelationError": 1.965094753586527e-13,
          "meanAbsoluteChange": 0.03924427323903409,
          "maxAbsoluteChange": 0.09029152382162631
        },
        "status": "checked"
      }
    },
    "maxControlDifferenceBetweenOrders": 0.0
  },
  "status": "checked"
}
`;
