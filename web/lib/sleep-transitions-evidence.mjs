// Group counts from scripts/sleep_transitions.py. Kemp B (2013), Sleep-EDF Expanded 1.0.0, ODC-By 1.0.
export const transitions = {
  "bootstrap": {
    "draws": 10000,
    "seed": 819,
    "unit": "participant"
  },
  "checks": {
    "epochs": 45446,
    "nights": 44,
    "trailingSeconds": 430
  },
  "doi": "10.13026/C2X676",
  "effects": {
    "change": {
      "bootstrap95": [
        -0.03650537327967834,
        -0.0023098044715033697
      ],
      "value": -0.019148572457544595
    },
    "changeMinusStable": {
      "bootstrap95": [
        -0.05175086991336558,
        -0.02377847376836666
      ],
      "value": -0.03737121160481584
    },
    "stable": {
      "bootstrap95": [
        0.005208538442571847,
        0.03328433541611304
      ],
      "value": 0.018222639147271243
    }
  },
  "epochs": 39835,
  "features": "1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a",
  "groups": {
    "change": {
      "confusion": {
        "combined": [
          [
            236,
            171,
            4,
            5,
            13
          ],
          [
            131,
            391,
            135,
            33,
            322
          ],
          [
            33,
            84,
            1032,
            398,
            136
          ],
          [
            4,
            0,
            313,
            576,
            2
          ],
          [
            2,
            5,
            68,
            18,
            252
          ]
        ],
        "eeg": [
          [
            292,
            119,
            5,
            5,
            8
          ],
          [
            227,
            380,
            148,
            35,
            222
          ],
          [
            56,
            77,
            1092,
            374,
            84
          ],
          [
            5,
            0,
            318,
            571,
            1
          ],
          [
            10,
            20,
            88,
            17,
            210
          ]
        ]
      },
      "epochs": 4364,
      "paired": {
        "bothCorrect": 2188,
        "bothWrong": 1520,
        "corrected": 299,
        "lost": 357
      }
    },
    "stable": {
      "confusion": {
        "combined": [
          [
            1293,
            832,
            7,
            7,
            177
          ],
          [
            127,
            628,
            353,
            36,
            906
          ],
          [
            141,
            298,
            14663,
            2118,
            543
          ],
          [
            25,
            2,
            427,
            5009,
            3
          ],
          [
            50,
            291,
            895,
            112,
            5098
          ]
        ],
        "eeg": [
          [
            1581,
            635,
            7,
            6,
            87
          ],
          [
            317,
            663,
            355,
            60,
            655
          ],
          [
            242,
            403,
            14490,
            2148,
            480
          ],
          [
            31,
            0,
            482,
            4952,
            1
          ],
          [
            242,
            740,
            983,
            142,
            4339
          ]
        ]
      },
      "epochs": 34041,
      "paired": {
        "bothCorrect": 24761,
        "bothWrong": 6086,
        "corrected": 1930,
        "lost": 1264
      }
    },
    "unpaired": {
      "confusion": {
        "combined": [
          [
            307,
            100,
            2,
            1,
            18
          ],
          [
            44,
            113,
            18,
            17,
            133
          ],
          [
            1,
            7,
            93,
            32,
            18
          ],
          [
            1,
            0,
            1,
            13,
            0
          ],
          [
            1,
            16,
            9,
            4,
            481
          ]
        ],
        "eeg": [
          [
            339,
            80,
            1,
            1,
            7
          ],
          [
            89,
            121,
            43,
            17,
            55
          ],
          [
            8,
            6,
            107,
            28,
            2
          ],
          [
            1,
            0,
            1,
            13,
            0
          ],
          [
            34,
            57,
            16,
            13,
            391
          ]
        ]
      },
      "epochs": 1430,
      "paired": {
        "bothCorrect": 870,
        "bothWrong": 322,
        "corrected": 137,
        "lost": 101
      }
    }
  },
  "index": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "license": "ODC-By 1.0",
  "limits": "Secondary analysis. Reference labels define changes. Gaps are unpaired. Results depend on stage mix, fixed models and pooled treatment nights.",
  "nights": 44,
  "order": [
    "bothCorrect",
    "corrected",
    "lost",
    "bothWrong"
  ],
  "parent": "bf91c130c4e16f5bf11f0f6bcbd38e94789e7b6c",
  "people": 22,
  "protocol": "cdc3da6a38cccd5ef232b1c7391f41603b5a4868",
  "schema": "cerebro-sleep-transitions-v1",
  "source": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "stages": [
    "W",
    "1",
    "2",
    "3+4",
    "R"
  ],
  "transitions": [
    [
      [
        1278,
        15,
        303,
        720
      ],
      [
        154,
        56,
        67,
        249
      ],
      [
        8,
        2,
        1,
        4
      ],
      [
        0,
        0,
        0,
        1
      ],
      [
        7,
        0,
        0,
        1
      ]
    ],
    [
      [
        121,
        2,
        46,
        82
      ],
      [
        442,
        186,
        221,
        1201
      ],
      [
        514,
        39,
        80,
        173
      ],
      [
        1,
        0,
        0,
        0
      ],
      [
        93,
        15,
        3,
        6
      ]
    ],
    [
      [
        80,
        3,
        9,
        17
      ],
      [
        80,
        46,
        22,
        188
      ],
      [
        13945,
        718,
        545,
        2555
      ],
      [
        531,
        44,
        39,
        279
      ],
      [
        98,
        36,
        8,
        69
      ]
    ],
    [
      [
        17,
        1,
        1,
        4
      ],
      [
        1,
        0,
        1,
        19
      ],
      [
        376,
        36,
        49,
        320
      ],
      [
        4887,
        122,
        65,
        392
      ],
      [
        1,
        2,
        0,
        6
      ]
    ],
    [
      [
        11,
        1,
        7,
        27
      ],
      [
        41,
        13,
        14,
        61
      ],
      [
        54,
        3,
        10,
        14
      ],
      [
        0,
        0,
        0,
        0
      ],
      [
        4209,
        889,
        130,
        1218
      ]
    ]
  ]
};
