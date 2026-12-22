// Aggregates only. Regenerate with scripts/emn2_raw.py.
export const evidence = {
  "allFiles": {
    "retained": 1274,
    "samples": 6063023,
    "tail": 25519,
    "windows": 5896
  },
  "analyzed": {
    "retained": 1051,
    "samples": 1206245,
    "tail": 5093,
    "windows": 1173
  },
  "bands": [
    [
      5,
      8
    ],
    [
      8,
      10
    ],
    [
      10,
      12
    ],
    [
      12,
      30
    ],
    [
      30,
      51
    ]
  ],
  "bootstrapDraws": 10000,
  "bootstrapSeed": 701,
  "bytes": 2172013102,
  "channel": "PZ",
  "channelCheck": [
    {
      "channel": "AF7",
      "rho": [
        0.8058823529411765,
        0.788235294117647,
        0.538235294117647,
        0.6705882352941177,
        0.538235294117647
      ],
      "sessions": 16
    },
    {
      "channel": "AF8",
      "rho": [
        0.4441176470588235,
        0.5705882352941177,
        0.8941176470588235,
        0.2647058823529412,
        0.611764705882353
      ],
      "sessions": 16
    },
    {
      "channel": "PZ",
      "rho": [
        0.7676470588235293,
        0.7617647058823529,
        0.5205882352941177,
        0.711764705882353,
        0.8470588235294119
      ],
      "sessions": 16
    }
  ],
  "eligible": 36,
  "excludedByWindowRule": 28,
  "extensionCommit": "16ae9f736b259efbea22ae914d255cf5ef8e221f",
  "externalReplication": "pending",
  "features": [
    "theta",
    "lowAlpha",
    "highAlpha",
    "beta",
    "lowGamma"
  ],
  "fileId": 1173509,
  "files": 80,
  "flow": {
    "flagged": 4,
    "included": 35,
    "incomplete": 1,
    "screened": 40
  },
  "heartSha256": "1ffa34c08b7aa83fdba0893a58077463e06d0f7bda1806043659a0aef60fbf1d",
  "hz": 256,
  "interactions": [
    {
      "band": "theta",
      "df": 33,
      "difference": 3.289708466880435,
      "f": 5.982227331431989,
      "holmP": 0.11970169709144002,
      "p": 0.019950282848573336,
      "realChange": 2.4249465271304347,
      "shamChange": -0.8647619397500002,
      "welch95": [
        0.7339402759791382,
        5.845476657781731
      ],
      "welchP": 0.013535740151214769
    },
    {
      "band": "alpha",
      "df": 33,
      "difference": 2.52175777907971,
      "f": 4.723161798084736,
      "holmP": 0.14596334470131483,
      "p": 0.03703769814128415,
      "realChange": 1.5212457579130436,
      "shamChange": -1.0005120211666667,
      "welch95": [
        0.4614654854235356,
        4.582050072735885
      ],
      "welchP": 0.018049238834200194
    },
    {
      "band": "lowAlpha",
      "df": 33,
      "difference": 2.787666069699276,
      "f": 4.984774304627385,
      "holmP": 0.14596334470131483,
      "p": 0.032472160055556004,
      "realChange": 1.9735265607826091,
      "shamChange": -0.8141395089166669,
      "welch95": [
        0.5336038817653166,
        5.041728257633235
      ],
      "welchP": 0.01702574200671361
    },
    {
      "band": "highAlpha",
      "df": 33,
      "difference": 2.1385036202028984,
      "f": 3.5888355138905212,
      "holmP": 0.14596334470131483,
      "p": 0.06696063760721725,
      "realChange": 1.1082470358695653,
      "shamChange": -1.0302565843333331,
      "welch95": [
        0.11109554905235886,
        4.165911691353438
      ],
      "welchP": 0.03936153918889229
    },
    {
      "band": "beta",
      "df": 33,
      "difference": 3.175225263539855,
      "f": 4.608098165737983,
      "holmP": 0.14596334470131483,
      "p": 0.039265386673065464,
      "realChange": 2.038904520956522,
      "shamChange": -1.1363207425833333,
      "welch95": [
        0.27053715894139296,
        6.0799133681383175
      ],
      "welchP": 0.03337552862235107
    },
    {
      "band": "lowGamma",
      "df": 33,
      "difference": 3.308532648018116,
      "f": 5.198946239620873,
      "holmP": 0.14596334470131483,
      "p": 0.029192668940262966,
      "realChange": 1.9511620754347827,
      "shamChange": -1.3573705725833334,
      "welch95": [
        0.3468139667545622,
        6.27025132928167
      ],
      "welchP": 0.030134927834485032
    }
  ],
  "labels": [
    "Pre",
    "Post"
  ],
  "license": "CC0-1.0",
  "limitations": "Exploratory session timing in one study. Sensor order unconfirmed. No clinical inference.",
  "lowAlpha": {
    "Real": {
      "increased": 17,
      "ties": 0,
      "total": 23
    },
    "Sham": {
      "increased": 7,
      "ties": 0,
      "total": 12
    }
  },
  "matched": [
    {
      "allTimingHolmP": 1.0,
      "balancedAccuracy": 0.5833333333333334,
      "bootstrap95": [
        0.5,
        0.75
      ],
      "confusion": [
        [
          3,
          3
        ],
        [
          2,
          4
        ]
      ],
      "constantPreAccuracy": 0.5,
      "holmP": 0.8068,
      "model": "spectral",
      "participants": 6,
      "swapP": 0.4034
    },
    {
      "allTimingHolmP": 1.0,
      "balancedAccuracy": 0.5833333333333334,
      "bootstrap95": [
        0.5,
        0.75
      ],
      "confusion": [
        [
          4,
          2
        ],
        [
          3,
          3
        ]
      ],
      "constantPreAccuracy": 0.5,
      "holmP": 0.8068,
      "model": "cardiac",
      "participants": 6,
      "swapP": 0.5292
    },
    {
      "allTimingHolmP": 1.0,
      "balancedAccuracy": 0.6666666666666666,
      "bootstrap95": [
        0.5,
        0.8333333333333334
      ],
      "confusion": [
        [
          4,
          2
        ],
        [
          2,
          4
        ]
      ],
      "constantPreAccuracy": 0.5,
      "holmP": 0.7539,
      "model": "combined",
      "participants": 6,
      "swapP": 0.2513
    }
  ],
  "method": "leave-one-person-out ridge",
  "missingCardiacPairs": 2,
  "penalty": 1,
  "primary": {
    "allTimingHolmP": 1.0,
    "balancedAccuracy": 0.5142857142857142,
    "bootstrap95": [
      0.44285714285714284,
      0.5857142857142857
    ],
    "confusion": [
      [
        16,
        19
      ],
      [
        15,
        20
      ]
    ],
    "constantPreAccuracy": 0.5,
    "participants": 35,
    "swapP": 0.4644
  },
  "protocolCommit": "14530d7f2f36c98460fa1a954bb2c58a27cf0e6e",
  "raw": [
    {
      "allTimingHolmP": 1.0,
      "balancedAccuracy": 0.625,
      "bootstrap95": [
        0.5,
        0.8125
      ],
      "confusion": [
        [
          5,
          3
        ],
        [
          3,
          5
        ]
      ],
      "constantPreAccuracy": 0.5,
      "holmP": 0.49410000000000004,
      "model": "spectral",
      "participants": 8,
      "swapP": 0.2094
    },
    {
      "allTimingHolmP": 1.0,
      "balancedAccuracy": 0.375,
      "bootstrap95": [
        0.1875,
        0.5
      ],
      "confusion": [
        [
          4,
          4
        ],
        [
          6,
          2
        ]
      ],
      "constantPreAccuracy": 0.5,
      "holmP": 0.9039,
      "model": "covariance",
      "participants": 8,
      "swapP": 0.9039
    },
    {
      "allTimingHolmP": 1.0,
      "balancedAccuracy": 0.625,
      "bootstrap95": [
        0.5,
        0.8125
      ],
      "confusion": [
        [
          6,
          2
        ],
        [
          4,
          4
        ]
      ],
      "constantPreAccuracy": 0.5,
      "holmP": 0.49410000000000004,
      "model": "quality",
      "participants": 8,
      "swapP": 0.1647
    }
  ],
  "rawSha256": "0b5b247e4e9e001fb927b847bf6f359bd0f002293062f946de499529efe0ded3",
  "sensitivity": {
    "matched": [
      {
        "allTimingHolmP": 1.0,
        "balancedAccuracy": 0.625,
        "bootstrap95": [
          0.5,
          0.8125
        ],
        "confusion": [
          [
            4,
            4
          ],
          [
            2,
            6
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.6069,
        "model": "spectral",
        "participants": 8,
        "swapP": 0.2023
      },
      {
        "allTimingHolmP": 1.0,
        "balancedAccuracy": 0.5625,
        "bootstrap95": [
          0.5,
          0.6875
        ],
        "confusion": [
          [
            5,
            3
          ],
          [
            4,
            4
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.6069,
        "model": "cardiac",
        "participants": 8,
        "swapP": 0.4934
      },
      {
        "allTimingHolmP": 1.0,
        "balancedAccuracy": 0.625,
        "bootstrap95": [
          0.5,
          0.8125
        ],
        "confusion": [
          [
            6,
            2
          ],
          [
            4,
            4
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.6069,
        "model": "combined",
        "participants": 8,
        "swapP": 0.2372
      }
    ],
    "pairsByPosition": [
      22,
      28,
      10,
      32,
      31
    ],
    "planCommit": "2cdf889ac31905c549eedc83cee7dc7ccd48aa62",
    "positions": [
      2,
      3,
      5
    ],
    "raw": [
      {
        "allTimingHolmP": 1.0,
        "balancedAccuracy": 0.6,
        "bootstrap95": [
          0.5,
          0.75
        ],
        "confusion": [
          [
            6,
            4
          ],
          [
            4,
            6
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.492,
        "model": "spectral",
        "participants": 10,
        "swapP": 0.246
      },
      {
        "allTimingHolmP": 1.0,
        "balancedAccuracy": 0.55,
        "bootstrap95": [
          0.4,
          0.7
        ],
        "confusion": [
          [
            8,
            2
          ],
          [
            7,
            3
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.492,
        "model": "quality",
        "participants": 10,
        "swapP": 0.3739
      }
    ],
    "scope": "post hoc sensitivity only"
  },
  "sha256": "64c3e5f5307db70e164d80b455ddedfc8fbe8db03ddf33c8baa150328b09c629",
  "source": "10.5683/SP3/EM7LQJ",
  "summaryFusion": {
    "matched": [
      {
        "allTimingHolmP": 1.0,
        "balancedAccuracy": 0.5344827586206896,
        "bootstrap95": [
          0.41379310344827586,
          0.6551724137931034
        ],
        "confusion": [
          [
            16,
            13
          ],
          [
            14,
            15
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.3343,
        "model": "spectral",
        "participants": 29,
        "swapP": 0.3343
      },
      {
        "allTimingHolmP": 0.081,
        "balancedAccuracy": 0.6551724137931034,
        "bootstrap95": [
          0.5689655172413793,
          0.7413793103448276
        ],
        "confusion": [
          [
            20,
            9
          ],
          [
            11,
            18
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.0162,
        "model": "cardiac",
        "participants": 29,
        "swapP": 0.0054
      },
      {
        "allTimingHolmP": 0.1554,
        "balancedAccuracy": 0.6379310344827587,
        "bootstrap95": [
          0.5517241379310345,
          0.7413793103448276
        ],
        "confusion": [
          [
            19,
            10
          ],
          [
            11,
            18
          ]
        ],
        "constantPreAccuracy": 0.5,
        "holmP": 0.0222,
        "model": "combined",
        "participants": 29,
        "swapP": 0.0111
      }
    ],
    "planCommit": "6f47d904eab0656eb65de50c6bb09eb6be1c9ec4",
    "scope": "post hoc matched PZ summaries"
  },
  "swapDraws": 9999,
  "swapSeed": 702,
  "timingTests": 15,
  "version": "2.0"
};
