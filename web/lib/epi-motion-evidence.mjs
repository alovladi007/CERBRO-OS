// Generated from docs/EPI-MOTION-RECOVERY-RESULTS.json for the offline shell. Preserve the terminal newline.
export const motionReportText = `{
  "acquisitions": 1,
  "additionalAcquisitions": 0,
  "byLevelAndKind": {
    "high": {
      "rotation": {
        "improved": 6,
        "refused": 0,
        "tied": 0,
        "worse": 0
      },
      "translation": {
        "improved": 6,
        "refused": 0,
        "tied": 0,
        "worse": 0
      }
    },
    "low": {
      "rotation": {
        "improved": 6,
        "refused": 0,
        "tied": 0,
        "worse": 0
      },
      "translation": {
        "improved": 6,
        "refused": 0,
        "tied": 0,
        "worse": 0
      }
    }
  },
  "cases": [
    {
      "axis": "X",
      "baselineRmsMm": 0.25,
      "command": -0.25,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.24138812719756306,
        "finalCorrelation": 0.9999224209849872,
        "improvementMm": 0.21537136609775834,
        "initialCorrelation": 0.9996840720022161,
        "offAxisFdMm": 0.023222481665475126,
        "rmsMm": 0.034628633902241655,
        "signedEstimate": -0.21816564553208792
      },
      "kind": "translation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "mm"
    },
    {
      "axis": "X",
      "baselineRmsMm": 0.25,
      "command": 0.25,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.2351498737557744,
        "finalCorrelation": 0.9999227109894584,
        "improvementMm": 0.19675359976410028,
        "initialCorrelation": 0.9997163293951442,
        "offAxisFdMm": 0.033692159584337245,
        "rmsMm": 0.0532464002358997,
        "signedEstimate": 0.20145771417143718
      },
      "kind": "translation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "mm"
    },
    {
      "axis": "X",
      "baselineRmsMm": 1.0,
      "command": -1.0,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.9966810091764438,
        "finalCorrelation": 0.998760958484698,
        "improvementMm": 0.8746568940445942,
        "initialCorrelation": 0.9948191637621013,
        "offAxisFdMm": 0.10494462754173568,
        "rmsMm": 0.12534310595540582,
        "signedEstimate": -0.891736381634708
      },
      "kind": "translation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "mm"
    },
    {
      "axis": "X",
      "baselineRmsMm": 1.0,
      "command": 1.0,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.9673777029039548,
        "finalCorrelation": 0.998791369550809,
        "improvementMm": 0.8076069738202476,
        "initialCorrelation": 0.9953527009529288,
        "offAxisFdMm": 0.1391747545183155,
        "rmsMm": 0.19239302617975243,
        "signedEstimate": 0.8282029483856392
      },
      "kind": "translation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "mm"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 0.25,
      "command": -0.25,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.23768166789771702,
        "finalCorrelation": 0.9999467408703163,
        "improvementMm": 0.21223767788303433,
        "initialCorrelation": 0.9997327354087371,
        "offAxisFdMm": 0.022995888342308646,
        "rmsMm": 0.037762322116965674,
        "signedEstimate": -0.21468577955540838
      },
      "kind": "translation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "mm"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 0.25,
      "command": 0.25,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.24515936371429808,
        "finalCorrelation": 0.9999480377289253,
        "improvementMm": 0.2171112336605185,
        "initialCorrelation": 0.9997265550651633,
        "offAxisFdMm": 0.02567476344243352,
        "rmsMm": 0.03288876633948152,
        "signedEstimate": 0.21948460027186456
      },
      "kind": "translation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "mm"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 1.0,
      "command": -1.0,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.9662991775862964,
        "finalCorrelation": 0.9991983636828159,
        "improvementMm": 0.8785372292565098,
        "initialCorrelation": 0.9956286479009214,
        "offAxisFdMm": 0.07912039037770957,
        "rmsMm": 0.12146277074349024,
        "signedEstimate": -0.8871787872085868
      },
      "kind": "translation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "mm"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 1.0,
      "command": 1.0,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 1.0029987302247034,
        "finalCorrelation": 0.9992123483582095,
        "improvementMm": 0.8906332882272426,
        "initialCorrelation": 0.9955403028802599,
        "offAxisFdMm": 0.09749353313809013,
        "rmsMm": 0.10936671177275738,
        "signedEstimate": 0.9055051970866134
      },
      "kind": "translation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "mm"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 0.25,
      "command": -0.25,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.23543887996961863,
        "finalCorrelation": 0.9999774953106956,
        "improvementMm": 0.21655453351382573,
        "initialCorrelation": 0.9998920940186461,
        "offAxisFdMm": 0.01753629047503899,
        "rmsMm": 0.033445466486174275,
        "signedEstimate": -0.21790258949457963
      },
      "kind": "translation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "mm"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 0.25,
      "command": 0.25,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.23685393534324403,
        "finalCorrelation": 0.99997972562301,
        "improvementMm": 0.22586275896044516,
        "initialCorrelation": 0.9998902649373211,
        "offAxisFdMm": 0.010556088892104134,
        "rmsMm": 0.02413724103955484,
        "signedEstimate": 0.22629784645113987
      },
      "kind": "translation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "mm"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 1.0,
      "command": -1.0,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 1.0016394301040614,
        "finalCorrelation": 0.9997225463278259,
        "improvementMm": 0.923656324156427,
        "initialCorrelation": 0.9982622676441318,
        "offAxisFdMm": 0.06895839725421966,
        "rmsMm": 0.07634367584357307,
        "signedEstimate": -0.9326810328498418
      },
      "kind": "translation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "mm"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 1.0,
      "command": 1.0,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.989518591878304,
        "finalCorrelation": 0.9997414422509249,
        "improvementMm": 0.9430163359606398,
        "initialCorrelation": 0.9982335405377277,
        "offAxisFdMm": 0.04348774896844052,
        "rmsMm": 0.056983664039360206,
        "signedEstimate": 0.9460308429098635
      },
      "kind": "translation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "mm"
    },
    {
      "axis": "X",
      "baselineRmsMm": 0.22702243987471246,
      "command": -0.005,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.20139043578031415,
        "finalCorrelation": 0.9999496058103848,
        "improvementMm": 0.1566620219512292,
        "initialCorrelation": 0.9999307592953843,
        "offAxisFdMm": 0.027613698368340316,
        "rmsMm": 0.07036041792348327,
        "signedEstimate": -0.003475534748239477
      },
      "kind": "rotation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "rad"
    },
    {
      "axis": "X",
      "baselineRmsMm": 0.22702243987471246,
      "command": 0.005,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.22233713385516432,
        "finalCorrelation": 0.9999490550144512,
        "improvementMm": 0.18125248375544986,
        "initialCorrelation": 0.9999245645562573,
        "offAxisFdMm": 0.02130322212497587,
        "rmsMm": 0.0457699561192626,
        "signedEstimate": 0.004020678234603769
      },
      "kind": "rotation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "rad"
    },
    {
      "axis": "X",
      "baselineRmsMm": 0.9080755706569569,
      "command": -0.02,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.8263955671267703,
        "finalCorrelation": 0.9993493526021264,
        "improvementMm": 0.652038361705811,
        "initialCorrelation": 0.9990455442806245,
        "offAxisFdMm": 0.1038669853579989,
        "rmsMm": 0.25603720895114596,
        "signedEstimate": -0.01445057163537543
      },
      "kind": "rotation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "rad"
    },
    {
      "axis": "X",
      "baselineRmsMm": 0.9080755706569568,
      "command": 0.02,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.8990034820718474,
        "finalCorrelation": 0.9993358718400176,
        "improvementMm": 0.7405578807124776,
        "initialCorrelation": 0.9989409463634329,
        "offAxisFdMm": 0.0780296833327215,
        "rmsMm": 0.1675176899444791,
        "signedEstimate": 0.01641947597478252
      },
      "kind": "rotation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "rad"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 0.23461863271336383,
      "command": -0.005,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.1935374189569305,
        "finalCorrelation": 0.9999375297541405,
        "improvementMm": 0.16482403321766223,
        "initialCorrelation": 0.9999202235095981,
        "offAxisFdMm": 0.017047421666078432,
        "rmsMm": 0.0697945994957016,
        "signedEstimate": -0.003529799945817041
      },
      "kind": "rotation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "rad"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 0.23461863271336386,
      "command": 0.005,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.200368999880486,
        "finalCorrelation": 0.9999375038730561,
        "improvementMm": 0.1697232623673678,
        "initialCorrelation": 0.9999195705254262,
        "offAxisFdMm": 0.018627618003094377,
        "rmsMm": 0.06489537034599607,
        "signedEstimate": 0.003634827637547833
      },
      "kind": "rotation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "rad"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 0.9384598672515375,
      "command": -0.02,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.7797901245295791,
        "finalCorrelation": 0.9992131657056014,
        "improvementMm": 0.6731886315641433,
        "initialCorrelation": 0.9989427369444535,
        "offAxisFdMm": 0.05963270516843723,
        "rmsMm": 0.2652712356873942,
        "signedEstimate": -0.014403148387222836
      },
      "kind": "rotation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "rad"
    },
    {
      "axis": "Y",
      "baselineRmsMm": 0.9384598672515375,
      "command": 0.02,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.7817399803235597,
        "finalCorrelation": 0.999202934385961,
        "improvementMm": 0.672556676306539,
        "initialCorrelation": 0.9989386304609198,
        "offAxisFdMm": 0.06275842284614906,
        "rmsMm": 0.2659031909449985,
        "signedEstimate": 0.014379631149548213
      },
      "kind": "rotation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "rad"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 0.26355257764771073,
      "command": -0.005,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.2079790544214319,
        "finalCorrelation": 0.9998839344411151,
        "improvementMm": 0.1989569609830213,
        "initialCorrelation": 0.9998494298812898,
        "offAxisFdMm": 0.018606528892518664,
        "rmsMm": 0.06459561666468944,
        "signedEstimate": -0.0037874505105782645
      },
      "kind": "rotation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "rad"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 0.26355257764771073,
      "command": 0.005,
      "fit": {
        "aboveLimit": false,
        "fdDecision": "correct",
        "fdMm": 0.21896999858565105,
        "finalCorrelation": 0.9998783169420002,
        "improvementMm": 0.19503446870492439,
        "initialCorrelation": 0.9998418149193318,
        "offAxisFdMm": 0.031836217715367786,
        "rmsMm": 0.06851810894278634,
        "signedEstimate": 0.003742675617405666
      },
      "kind": "rotation",
      "level": "low",
      "reason": null,
      "status": "improved",
      "truthFdMm": 0.25,
      "unit": "rad"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 1.0541938386250895,
      "command": -0.02,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.8011147683467712,
        "finalCorrelation": 0.9985400087644989,
        "improvementMm": 0.7798684780469349,
        "initialCorrelation": 0.9980009659204963,
        "offAxisFdMm": 0.059837647812358695,
        "rmsMm": 0.27432536057815454,
        "signedEstimate": -0.014825542410688251
      },
      "kind": "rotation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "rad"
    },
    {
      "axis": "Z",
      "baselineRmsMm": 1.0541938386250895,
      "command": 0.02,
      "fit": {
        "aboveLimit": true,
        "fdDecision": "correct",
        "fdMm": 0.9099599706275008,
        "finalCorrelation": 0.9984989157215428,
        "improvementMm": 0.771633987324531,
        "initialCorrelation": 0.9979151719395036,
        "offAxisFdMm": 0.16579861945698715,
        "rmsMm": 0.28255985130055844,
        "signedEstimate": 0.014883227023410273
      },
      "kind": "rotation",
      "level": "high",
      "reason": null,
      "status": "improved",
      "truthFdMm": 1.0,
      "unit": "rad"
    }
  ],
  "counts": {
    "improved": 24,
    "refused": 0,
    "tied": 0,
    "worse": 0
  },
  "credit": "Hsu AL, Chou KH, Chao YP, Fan HY, Wu CW and Chen JH, PLOS ONE 2016. OpenfMRI and NSF OCI-1131441 (R. Poldrack, PI).",
  "dataset": "ds000172",
  "doi": "10.1371/journal.pone.0148393",
  "fdByLevel": {
    "high": {
      "correct": 12,
      "incorrect": 0,
      "unavailable": 0
    },
    "low": {
      "correct": 12,
      "incorrect": 0,
      "unavailable": 0
    }
  },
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
  "gitAnnexMd5": "c41caa1ba8c3ccb1ec5e23f24d86f44b",
  "license": "PDDL 1.0",
  "mask": {
    "componentVoxels": 17375,
    "fitMaskVoxels": 17204,
    "measurementVoxels": 13575,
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
  "maskSha256": {
    "fit": "f038bd44f7fad048ad1dd888511b23c5f1813b9e25dacf4cca31cb5b6420e7ae",
    "measurement": "06220a20e3bf1ce6603d970183b6bf832793e13763cf04c914f019372819dd19"
  },
  "maxErrors": {
    "baselineAnalyticMm": 1.6653345369377348e-16,
    "baselineMomentMm": 3.3306690738754696e-16,
    "centerMm": 0.0,
    "fdMm": 2.220446049250313e-16,
    "fittedMapMm": 1.1368683772161603e-13,
    "fittedMomentMm": 1.1171619185290638e-15,
    "inverseIndex": 2.842170943040401e-14,
    "roundTripMm": 1.4210854715202004e-14,
    "trilinearIntensity": 4.234834705130197e-11
  },
  "methodSha256": {
    "docs/EPI-MOTION-RECOVERY-PLAN.md": "976e5d3394a667eb97ec6f389c3420c191a3f48b6ffc623a23a511b3bd10384b",
    "docs/EPI-WATER-PHANTOM-PLAN.md": "88ae685db17300d02c66be347c51b1366c1452bc510826706d45d1c8be830881",
    "docs/EPI-WATER-PHANTOM-RESULTS.json": "6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193",
    "scripts/epi_motion_recovery.py": "25c155e0915be400dac00d2263383acaea77884362ac4e2e2c84f10d08c26896",
    "scripts/epi_water_phantom.py": "9dc0849fdb8634f969548f9c647df7ac12b1d634b65d98834329d2a985d3fd22",
    "scripts/epi_water_source.py": "bed17e3a71e1b66c08a1621137bba96d173f21c5940884d962c8bc6a5ca6343f",
    "scripts/fmri_motion_qc.py": "7461a8d972d2b9eed55f2a6652dc70f1c85c3367e6e8046b71b1315b9a47e63f",
    "scripts/fmri_realign.py": "558d96342a6b46d086dfebc38c6e5d670710f41c7bfc0ce02fa6a53945fa9b71",
    "scripts/fmri_slice_timing.py": "7ab93e352678a8df38131c526b5e06955947ad225fbe2d58e40fae7e5e76d6b4",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee"
  },
  "originalProtocolCommit": "61f2ca8fb5b5cedab9b323087f7d554eabdec529",
  "participants": 0,
  "planSha256": "976e5d3394a667eb97ec6f389c3420c191a3f48b6ffc623a23a511b3bd10384b",
  "policy": {
    "fdRadiusMm": 50.0,
    "fdStrictlyAboveMm": 0.5,
    "fitSamples": 2048,
    "maxRotationRad": 0.1,
    "maxTranslationMm": 6.0,
    "minCorrelation": 0.9,
    "tieThroughMm": 1e-07
  },
  "primary": {
    "fraction": 1.0,
    "improved": 24,
    "total": 24
  },
  "protocolCommit": "01a52ae261d0e7045722b7d53ac639d67f245cba",
  "referenceIndex": 4,
  "refusalReasons": {},
  "release": "1.0.1",
  "schema": "cerbro-epi-motion-recovery-v1",
  "scope": "Digital motion added to one scanner water-phantom frame. All commands share this frame. No physical motion reference, device validation or clinical interpretation.",
  "sham": {
    "fdMm": 0.0,
    "finalCorrelation": 1.0,
    "imageBitwiseEqual": true,
    "improvementMm": 0.0,
    "initialCorrelation": 1.0,
    "rmsMm": 0.0
  },
  "signPairs": [
    {
      "absoluteSum": 0.01670793136065074,
      "axis": "X",
      "kind": "translation",
      "level": "low",
      "unit": "mm"
    },
    {
      "absoluteSum": 0.0635334332490688,
      "axis": "X",
      "kind": "translation",
      "level": "high",
      "unit": "mm"
    },
    {
      "absoluteSum": 0.004798820716456181,
      "axis": "Y",
      "kind": "translation",
      "level": "low",
      "unit": "mm"
    },
    {
      "absoluteSum": 0.018326409878026584,
      "axis": "Y",
      "kind": "translation",
      "level": "high",
      "unit": "mm"
    },
    {
      "absoluteSum": 0.008395256956560238,
      "axis": "Z",
      "kind": "translation",
      "level": "low",
      "unit": "mm"
    },
    {
      "absoluteSum": 0.013349810060021672,
      "axis": "Z",
      "kind": "translation",
      "level": "high",
      "unit": "mm"
    },
    {
      "absoluteSum": 0.0005451434863642923,
      "axis": "X",
      "kind": "rotation",
      "level": "low",
      "unit": "rad"
    },
    {
      "absoluteSum": 0.0019689043394070915,
      "axis": "X",
      "kind": "rotation",
      "level": "high",
      "unit": "rad"
    },
    {
      "absoluteSum": 0.00010502769173079173,
      "axis": "Y",
      "kind": "rotation",
      "level": "low",
      "unit": "rad"
    },
    {
      "absoluteSum": 2.3517237674623714e-05,
      "axis": "Y",
      "kind": "rotation",
      "level": "high",
      "unit": "rad"
    },
    {
      "absoluteSum": 4.477489317259841e-05,
      "axis": "Z",
      "kind": "rotation",
      "level": "low",
      "unit": "rad"
    },
    {
      "absoluteSum": 5.7684612722021245e-05,
      "axis": "Z",
      "kind": "rotation",
      "level": "high",
      "unit": "rad"
    }
  ],
  "sourceCommit": "db43ca0eb71060163c98c24d98f3f65c6145664d",
  "versions": {
    "nibabel": "5.3.2",
    "numpy": "2.2.6",
    "python": "3.12.16",
    "scipy": "1.15.3"
  }
}
`;
