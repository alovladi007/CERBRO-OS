// Aggregate output of scripts/eeg_encoder_score.py, run December 24, 2026 at commit ff1de84.
// All 100 pre-specified fits were complete before scoring. No recordings, weights or per-person values.
export const evaluation = {
 "attribution": "PhysioNet EEGMMIDB 1.0.0, Schalk G (2009), ODC-By 1.0, doi:10.13026/C28G6P. BNCI 001-2014, Brunner et al., Graz University of Technology, CC BY-ND 4.0. Cho et al. (2017), GigaDB, doi:10.5524/100295.",
 "files": 397,
 "fits": 100,
 "innerReplay": {
  "complete": true,
  "expected": 100,
  "maxAbsoluteError": 3.3306690738754696e-16,
  "pairedByFold": [
   10,
   10,
   10,
   10,
   10
  ],
  "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
  "schema": "cerbro-validation-replay-v1",
  "tolerance": 1e-12,
  "trainingSha256": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf",
  "verified": {
   "post": 50,
   "pre": 50
  }
 },
 "limitations": "Exploratory after seeing Graz results. Training starts are not independent studies. Directional cue prediction only. No clinical use.",
 "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
 "referenceSha256": {
  "cho": "b9cbab400266b0c5811b1652250fdb4e7aee4f03f6f11c922a66b2361a47038c",
  "transfer": "8ecb1ac40bb4ebd2a17dacf2350af485dd2d1b9edd40187d58c1d4e03f5f5db6"
 },
 "schema": "cerbro-encoder-transfer-v1",
 "sha256": {
  "cho-2017.lock.json": "fd753e39835a98403fbe188d7048a59239d998d1ac60f9fb8d5a559dedf70217",
  "cho_study.py": "f3578ffa41a548f1cd3bf5ec923f09bfc6ae3364bbbdda8d25e3d54217a00c46",
  "eeg_encoder_score.py": "d3e08be4b45c1c88e3eed9c591832dcb49654726a50b4689ecc519ef78b02cb8",
  "eeg_fit_audit.py": "04c1a555bed75c6f5eef9026fa817cd682a485ae4adac4f6278bc3922311f0b0",
  "eeg_training_cache.py": "24f7837e6b67b9bd502f9893efff157de92093ab72afe4b4162aabc52a212fb1",
  "eeg_validation_replay.py": "91740232d1e96feb65775849393adf18d12545228e3f40e1b5b7f257044ea8b4",
  "graz-2a.lock.json": "6c0421fce3949278058dae0591a31ddbeed6a9dde5286fe67fa79a0b451ce8a0",
  "packed_imagery.py": "fa258a5e05a020be2be51adc188055ca7b16edbe69bf3c67f971a501b5326eef"
 },
 "studies": {
  "cho": {
   "differences": {
    "post-pre": {
     "bootstrap95": [
      -0.030108413015941148,
      0.022062607695434788
     ],
     "change": -0.003939591897971811
    },
    "post-spatial": {
     "bootstrap95": [
      -0.1422983069087716,
      -0.06402053149970735
     ],
     "change": -0.10193670630486412
    }
   },
   "models": {
    "post": {
     "above": 24,
     "balancedAccuracy": 0.49125373800968025,
     "below": 26,
     "bootstrap95": [
      0.4663040420891644,
      0.5157670741033685
     ],
     "confusion": [
      [
       3445,
       1400
      ],
      [
       3528,
       1303
      ]
     ],
     "tied": 0
    },
    "pre": {
     "above": 24,
     "balancedAccuracy": 0.4951933299076521,
     "below": 25,
     "bootstrap95": [
      0.4876396481877799,
      0.5030043779763571
     ],
     "confusion": [
      [
       1182,
       3663
      ],
      [
       1237,
       3594
      ]
     ],
     "tied": 1
    },
    "spatial": {
     "above": 44,
     "balancedAccuracy": 0.5931904443145444,
     "below": 5,
     "bootstrap95": [
      0.5681570172985597,
      0.6210097971043849
     ],
     "confusion": [
      [
       2660,
       2185
      ],
      [
       1754,
       3077
      ]
     ],
     "tied": 1
    }
   },
   "participants": 50,
   "starts": {
    "post": [
     0.4987616889178607,
     0.49445603266490773,
     0.49679673959057097,
     0.49157245221215334,
     0.48936535274008613,
     0.49519248543190664,
     0.4861400181081615,
     0.4951308496994649,
     0.49486032147735143,
     0.48859755978685937
    ],
    "pre": [
     0.49885135645954043,
     0.492189856290423,
     0.4948833072083235,
     0.49891677241253946,
     0.4956351383291569,
     0.49780127392339824,
     0.49292481974436975,
     0.4930954055070876,
     0.4973811528820991,
     0.4969780346645215
    ]
   },
   "trials": 9676
  },
  "graz": {
   "differences": {
    "post-pre": {
     "bootstrap95": [
      -0.07744829489401442,
      0.10870462821575463
     ],
     "change": 0.017218398502670262
    },
    "post-spatial": {
     "bootstrap95": [
      -0.2197414404597889,
      -0.060956549104716984
     ],
     "change": -0.14104145520984457
    }
   },
   "models": {
    "post": {
     "above": 5,
     "balancedAccuracy": 0.5060236868544086,
     "below": 4,
     "bootstrap95": [
      0.415329928425354,
      0.5973046054457486
     ],
     "confusion": [
      [
       583,
       582
      ],
      [
       581,
       600
      ]
     ],
     "tied": 0
    },
    "pre": {
     "above": 4,
     "balancedAccuracy": 0.4888052883517383,
     "below": 5,
     "bootstrap95": [
      0.46651738135207743,
      0.5090059032189735
     ],
     "confusion": [
      [
       587,
       578
      ],
      [
       619,
       562
      ]
     ],
     "tied": 0
    },
    "spatial": {
     "above": 9,
     "balancedAccuracy": 0.647065142064253,
     "below": 0,
     "bootstrap95": [
      0.5716357518152726,
      0.7343067999616777
     ],
     "confusion": [
      [
       663,
       502
      ],
      [
       316,
       865
      ]
     ],
     "tied": 0
    }
   },
   "participants": 9,
   "starts": {
    "post": [
     0.5565359813683549,
     0.4964913013732884,
     0.5114976289653836,
     0.5066044146377222,
     0.46337145277289793,
     0.48651897209331463,
     0.4647835818330796,
     0.5084918876856062,
     0.5524732319238191,
     0.509502354157231
    ],
    "pre": [
     0.4755423571516745,
     0.4893045217843486,
     0.48511352548128195,
     0.49772036631765165,
     0.4809772991493696,
     0.4899785682534436,
     0.47571688678143303,
     0.486333667990306,
     0.4817501756541167,
     0.4895153194630859
    ]
   },
   "trials": 2346
  },
  "source": {
   "differences": {
    "post-pre": {
     "bootstrap95": [
      0.12849346417538088,
      0.21540386092354516
     ],
     "change": 0.172114629858794
    },
    "post-spatial": {
     "bootstrap95": [
      0.050403029497390214,
      0.14440903834005916
     ],
     "change": 0.09760183324518722
    }
   },
   "models": {
    "post": {
     "above": 40,
     "balancedAccuracy": 0.687613988077367,
     "below": 3,
     "bootstrap95": [
      0.6496878867148622,
      0.7255902305195449
     ],
     "confusion": [
      [
       683,
       288
      ],
      [
       312,
       635
      ]
     ],
     "tied": 0
    },
    "pre": {
     "above": 25,
     "balancedAccuracy": 0.515499358218573,
     "below": 18,
     "bootstrap95": [
      0.48834763790410285,
      0.5412826307355662
     ],
     "confusion": [
      [
       522,
       449
      ],
      [
       480,
       467
      ]
     ],
     "tied": 0
    },
    "spatial": {
     "above": 34,
     "balancedAccuracy": 0.5900121548321798,
     "below": 8,
     "bootstrap95": [
      0.55820939026079,
      0.6229717192753707
     ],
     "confusion": [
      [
       597,
       374
      ],
      [
       410,
       537
      ]
     ],
     "tied": 1
    }
   },
   "participants": 43,
   "starts": {
    "post": [
     0.7020205665006289,
     0.6770300320940177,
     0.680499135058303,
     0.6881991587206772,
     0.6778482217653269,
     0.6817726130127718,
     0.6738417588989045,
     0.6894342722163926,
     0.6961504663693917,
     0.681245777588833
    ],
    "pre": [
     0.5210149894181987,
     0.5256617328766622,
     0.5126377588640498,
     0.5103446490327569,
     0.5237273403901984,
     0.5181513945968613,
     0.5241272239782556,
     0.52540570499829,
     0.5162132008985713,
     0.5305206530679771
    ]
   },
   "trials": 1918
  }
 },
 "training": {
  "hashes": {
   "eeg_encoder.py": "dcc83990aec0ce01e25686e834eee254d4c9bcdc827a98935760c38b36608c7a",
   "eeg_transfer.py": "ed8c060705a9939ccccaeb73622ddaf3ca6fe71eab854552589a550ef9ce28e6",
   "physionet_baseline.py": "a2a4ced47dc2dde72cdf8aecbeb6c0f64b5365834c44eda82525df5245934d91",
   "physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
   "physionet_imagery.py": "a1666f0ef2f338e72ef9fe92754f5cca7f2cc663dbc9adb5b70e8201d54b48c7"
  },
  "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
  "source": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
  "threads": 1,
  "torch": "2.8.0+cpu"
 },
 "validation": {
  "post": {
   "epochs": [
    37,
    26,
    15,
    25,
    12,
    14,
    12,
    10,
    40,
    13,
    35,
    33,
    40,
    35,
    34,
    39,
    35,
    25,
    40,
    38,
    31,
    9,
    4,
    9,
    8,
    16,
    17,
    40,
    32,
    40,
    3,
    12,
    40,
    35,
    6,
    22,
    20,
    33,
    31,
    13,
    6,
    4,
    13,
    5,
    7,
    4,
    4,
    5,
    6,
    35
   ],
   "meanLoss": 0.5700072257416108
  },
  "pre": {
   "epochs": [
    1,
    1,
    5,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    4,
    8,
    1,
    2,
    2,
    1,
    3,
    3,
    11,
    1,
    4,
    10,
    29,
    10,
    4,
    6,
    7,
    29,
    2,
    6,
    1,
    7,
    4,
    1,
    3,
    5,
    1,
    6,
    2,
    1,
    1,
    1,
    1,
    1,
    1,
    1,
    3,
    1,
    1
   ],
   "meanLoss": 0.6934998676921968
  }
 }
};
