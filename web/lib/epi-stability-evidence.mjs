// Exact bytes of docs/EPI-STABILITY-RESULTS.json including terminal newline.
export const stabilityReportText = `{
  "measurements": {
    "adjacentPairs": 141,
    "attrition": {
      "edge": 2,
      "extraGuard": 0,
      "inputFrames": 150,
      "retained": 142,
      "sourceRejected": 4,
      "unsupported": 2
    },
    "checkedTargetVoxels": 1927650,
    "dvars": [
      4.219518036005164,
      3.275409023514173
    ],
    "halves": [
      {
        "gainRange": [
          0.6286588580897093,
          0.9556413820201105
        ],
        "medianPairedRatioChangePct": 14.463809587461185,
        "medianSignalToFluctuation": [
          987.5507388835497,
          1140.977266740724
        ],
        "modeledChangePct": -24.850389571271837,
        "momentRatioRange": [
          51.51760063766719,
          67.87367215356991
        ],
        "observedMinusModeledPp": 1.1307241052189632,
        "pooledStd": [
          3.0278610488400566,
          2.6444918666144517
        ],
        "residualDf": 68,
        "slices": 20,
        "status": "measured",
        "targets": 71,
        "varianceChangePct": -23.719665466052874,
        "voxels": 13575
      },
      {
        "gainRange": [
          0.6286588580897093,
          0.9556413820201105
        ],
        "medianPairedRatioChangePct": 14.5726250785142,
        "medianSignalToFluctuation": [
          983.4204558007749,
          1142.1065317530702
        ],
        "modeledChangePct": -24.803449529460476,
        "momentRatioRange": [
          51.51760063766719,
          67.87367215356991
        ],
        "observedMinusModeledPp": 0.2498326113823417,
        "pooledStd": [
          3.034418407855836,
          2.6356921099581707
        ],
        "residualDf": 68,
        "slices": 20,
        "status": "measured",
        "targets": 71,
        "varianceChangePct": -24.553616918078134,
        "voxels": 13575
      }
    ],
    "identity": {
      "gainRange": [
        1.0,
        1.0
      ],
      "medianPairedRatioChangePct": 0.0,
      "medianSignalToFluctuation": [
        974.585120003929,
        974.585120003929
      ],
      "modeledChangePct": 2.220446049250313e-14,
      "momentRatioRange": [
        139.0,
        139.0
      ],
      "observedMinusModeledPp": -2.220446049250313e-14,
      "pooledStd": [
        3.0587995010793154,
        3.0587995010793154
      ],
      "residualDf": 139,
      "slices": 20,
      "status": "measured",
      "targets": 142,
      "varianceChangePct": 0.0,
      "voxels": 13575
    },
    "identityExact": true,
    "maximumAbsoluteError": {
      "dvars": 8.881784197001252e-16,
      "gain": 7.771561172376096e-16,
      "momentRatio": 8.526512829121202e-14,
      "residual": 1.2732925824820995e-11,
      "timedIntensity": 1.8189894035458565e-12
    },
    "nativeExact": true,
    "primary": {
      "absoluteShiftBands": {
        "oneSixthToThird": {
          "gainRange": [
            0.7137725367449521,
            0.8248950898346695
          ],
          "medianPairedRatioChangePct": 12.663238026779332,
          "medianSignalToFluctuation": [
            964.4171634132358,
            1094.2141868904941
          ],
          "modeledChangePct": -23.573329130483177,
          "momentRatioRange": [
            120.4905679073911,
            133.36080502165711
          ],
          "observedMinusModeledPp": 1.4049308414103798,
          "pooledStd": [
            3.2568210989547577,
            2.873239887729588
          ],
          "residualDf": 139,
          "slices": 8,
          "status": "measured",
          "targets": 142,
          "varianceChangePct": -22.168398289072798,
          "voxels": 5988
        },
        "thirdThroughHalf": {
          "gainRange": [
            0.6363554285435883,
            0.685566967620495
          ],
          "medianPairedRatioChangePct": 22.045038579574296,
          "medianSignalToFluctuation": [
            995.6119056651094,
            1216.8571195548311
          ],
          "modeledChangePct": -33.595462281273534,
          "momentRatioRange": [
            105.69798289813512,
            115.66757005053611
          ],
          "observedMinusModeledPp": 1.068405010977159,
          "pooledStd": [
            2.95567448373313,
            2.4278476352569385
          ],
          "residualDf": 139,
          "slices": 7,
          "status": "measured",
          "targets": 142,
          "varianceChangePct": -32.527057270296375,
          "voxels": 4611
        },
        "underOneSixth": {
          "gainRange": [
            0.8678711753123757,
            0.9565600997956771
          ],
          "medianPairedRatioChangePct": 5.093784031780069,
          "medianSignalToFluctuation": [
            961.016828834038,
            1014.2696733783883
          ],
          "modeledChangePct": -10.282447717078613,
          "momentRatioRange": [
            136.06559789193722,
            138.73961836236774
          ],
          "observedMinusModeledPp": 0.5983293256669686,
          "pooledStd": [
            2.7930034609869834,
            2.6543215721067313
          ],
          "residualDf": 139,
          "slices": 5,
          "status": "measured",
          "targets": 142,
          "varianceChangePct": -9.684118391411644,
          "voxels": 2976
        }
      },
      "gainRange": [
        0.6363554285435883,
        0.9565600997956771
      ],
      "medianPairedRatioChangePct": 13.510478682525351,
      "medianSignalToFluctuation": [
        974.585120003929,
        1121.4231558835236
      ],
      "modeledChangePct": -24.3225242923786,
      "momentRatioRange": [
        105.69798289813512,
        138.73961836236774
      ],
      "observedMinusModeledPp": 1.15076880532051,
      "pooledStd": [
        3.0587995010793154,
        2.6810904494839773
      ],
      "residualDf": 139,
      "slices": 20,
      "status": "measured",
      "targets": 142,
      "varianceChangePct": -23.17175548705809,
      "voxels": 13575
    }
  },
  "previousStudyCommit": "f049735a71247420f338fe5bb640c236fe10ef38",
  "protocolCommit": "6b872dbcf75681b3ce3478b9ab5cfbbf7315a978",
  "schema": "cerebro.epi-stability.v1",
  "sha256": {
    "docs/EPI-STABILITY-PLAN.md": "ef849fbaf830ae7a35d3f5e25168aa131bd2e93cf45a387691efbab5f86a1f24",
    "docs/EPI-WATER-PHANTOM-PLAN.md": "88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881",
    "docs/EPI-WATER-PHANTOM-RESULTS.json": "6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193",
    "scripts/epi_stability.py": "65fea65f23e244d616708717dd85b23af459ada4042ed6adf038bdb2cce80a52",
    "scripts/epi_water_phantom.py": "9dc0849fdb8634f969548f9c647df7ac12b1d634b65d98834329d2a985d3fd22",
    "scripts/epi_water_source.py": "bed17e3a71e1b66c08a1621137bba96d173f21c5940884d962c8bc6a5ca6343f",
    "scripts/fmri_motion_qc.py": "7461a8d972d2b9eed55f2a6652dc70f1c85c3367e6e8046b71b1315b9a47e63f",
    "scripts/fmri_realign.py": "558d96342a6b46d086dfebc38c6e5d670710f41c7bfc0ce02fa6a53945fa9b71",
    "scripts/fmri_run.py": "9468ce335cc9e96da0b4240bbc391ee35b114e7038f8c7d85cf1211d5c0afc16",
    "scripts/fmri_slice_timing.py": "7ab93e352678a8df38131c526b5e06955947ad225fbe2d58e40fae7e5e76d6b4",
    "scripts/fmri_stability.py": "aeaac1915f466790859a09778d011dcda56c0e242123fce6fb4a057bcd945684",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee"
  },
  "source": {
    "credit": "Hsu et al. 2016, OpenfMRI, NSF OCI-1131441",
    "dataset": "ds000172",
    "files": {
      "README": {
        "bytes": 1371,
        "sha256": "d9482f745b4df5d79e55629b0eadb29cc038826e7788f27b535eb455498a997c"
      },
      "dataset_description.json": {
        "bytes": 910,
        "sha256": "e75b56ffacded868a851860951c3159d5a53551dc8fc3b52a92ec12064b68dbf"
      },
      "sub-phantom02/func/sub-phantom02_task-rest_acq-voxelsize555_bold.json": {
        "bytes": 897,
        "sha256": "9bf8f3b76ac30ddebe6edb94af90de462b1371e1b912095be22979a2987a8784"
      },
      "sub-phantom02/func/sub-phantom02_task-rest_acq-voxelsize555_bold.nii.gz": {
        "bytes": 14973738,
        "sha256": "d22a5460c5344baaf347cbbafa47f9c3399d8a5230570dd50ace6ec19790d0b3"
      },
      "task-rest_bold.json": {
        "bytes": 507,
        "sha256": "9968e0bae1c3358ac880ebb43d521aaca5ef37a3b08dd8abccc5388b20044b74"
      }
    },
    "geometry": {
      "fieldTesla": 3,
      "shape": [
        64,
        64,
        24,
        150
      ],
      "sliceAxisInHeader": null,
      "sliceCode": 0,
      "trSeconds": 3.0,
      "voxelMm": [
        5.0,
        5.0,
        5.0
      ]
    },
    "gitAnnexMd5": "c41caa1ba8c3ccb1ec5e23f24d86f44b",
    "license": "PDDL 1.0",
    "release": "1.0.1",
    "sourceCommit": "db43ca0eb71060163c98c24d98f3f65c6145664d"
  },
  "support": {
    "acquisitions": 1,
    "additionalAcquisitions": 0,
    "inMemoryDirection": "k",
    "mask": {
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
      ],
      "threshold": 846.5
    },
    "model": "independent unit-variance noise with quadratic projection",
    "nativeGrid": true,
    "originalMissingDirectionRejected": true,
    "participants": 0,
    "pooledModelWeights": "native voxel residual variance",
    "referenceIndex": 4,
    "targetSeconds": 1.5,
    "timingOrder": [
      "native",
      "timed"
    ]
  },
  "versions": {
    "nibabel": "5.3.2",
    "numpy": "2.2.6",
    "python": "3.12.16",
    "scipy": "1.15.3"
  }
}
`;
