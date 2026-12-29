export const reviewBudget = {
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "audit": {
    "amplitude": 2856,
    "epochs": 45446,
    "movement": 83,
    "unknown": 2672
  },
  "bootstrap": {
    "draws": 10000,
    "seed": 821,
    "unit": "participant"
  },
  "byPosition": {
    "change": {
      "common": {
        "found": 235,
        "selected": 395
      },
      "disagreement": {
        "found": 421,
        "missed": 1456,
        "selected": 692
      },
      "epochs": 4364,
      "errors": 1877,
      "margin": {
        "found": 399,
        "missed": 1478,
        "selected": 706
      },
      "uniform": {
        "expectedFound": 186.79129109651942,
        "expectedSelected": 434.2681057904158
      }
    },
    "stable": {
      "common": {
        "found": 973,
        "selected": 1678
      },
      "disagreement": {
        "found": 1647,
        "missed": 5703,
        "selected": 3042
      },
      "epochs": 34041,
      "errors": 7350,
      "margin": {
        "found": 1651,
        "missed": 5699,
        "selected": 3051
      },
      "uniform": {
        "expectedFound": 731.2724994085814,
        "expectedSelected": 3386.4632898935315
      }
    },
    "unpaired": {
      "common": {
        "found": 76,
        "selected": 119
      },
      "disagreement": {
        "found": 139,
        "missed": 284,
        "selected": 229
      },
      "epochs": 1430,
      "errors": 423,
      "margin": {
        "found": 107,
        "missed": 316,
        "selected": 206
      },
      "uniform": {
        "expectedFound": 42.09006861331471,
        "expectedSelected": 142.26860431605283
      }
    }
  },
  "byStage": [
    {
      "common": {
        "found": 189,
        "selected": 223
      },
      "disagreement": {
        "found": 384,
        "missed": 953,
        "selected": 425
      },
      "epochs": 3173,
      "errors": 1337,
      "margin": {
        "found": 253,
        "missed": 1084,
        "selected": 427
      },
      "uniform": {
        "expectedFound": 133.1219742803335,
        "expectedSelected": 315.8774617037163
      }
    },
    {
      "common": {
        "found": 268,
        "selected": 444
      },
      "disagreement": {
        "found": 559,
        "missed": 1696,
        "selected": 860
      },
      "epochs": 3387,
      "errors": 2255,
      "margin": {
        "found": 461,
        "missed": 1794,
        "selected": 739
      },
      "uniform": {
        "expectedFound": 224.4750753982052,
        "expectedSelected": 337.17862994115256
      }
    },
    {
      "common": {
        "found": 574,
        "selected": 963
      },
      "disagreement": {
        "found": 898,
        "missed": 2911,
        "selected": 1592
      },
      "epochs": 19597,
      "errors": 3809,
      "margin": {
        "found": 928,
        "missed": 2881,
        "selected": 1800
      },
      "uniform": {
        "expectedFound": 378.9266900332122,
        "expectedSelected": 1949.5034707365498
      }
    },
    {
      "common": {
        "found": 67,
        "selected": 169
      },
      "disagreement": {
        "found": 106,
        "missed": 672,
        "selected": 267
      },
      "epochs": 6376,
      "errors": 778,
      "margin": {
        "found": 180,
        "missed": 598,
        "selected": 366
      },
      "uniform": {
        "expectedFound": 77.40097874496387,
        "expectedSelected": 634.2194681723171
      }
    },
    {
      "common": {
        "found": 186,
        "selected": 393
      },
      "disagreement": {
        "found": 260,
        "missed": 1211,
        "selected": 819
      },
      "epochs": 7302,
      "errors": 1471,
      "margin": {
        "found": 335,
        "missed": 1136,
        "selected": 631
      },
      "uniform": {
        "expectedFound": 146.2291406617009,
        "expectedSelected": 726.2209694462641
      }
    }
  ],
  "comparisons": {
    "disagreementMargin": {
      "difference": 0.008055712769819888,
      "improved": 15,
      "interval": [
        -0.0031484218832990986,
        0.019193475454346992
      ],
      "tied": 2,
      "worsened": 5
    },
    "disagreementUniform": {
      "difference": 0.1412826342258855,
      "improved": 22,
      "interval": [
        0.11796067744880039,
        0.164855439193324
      ],
      "tied": 0,
      "worsened": 0
    },
    "marginUniform": {
      "difference": 0.1332269214560656,
      "improved": 22,
      "interval": [
        0.11590341544819358,
        0.14983884351571608
      ],
      "tied": 0,
      "worsened": 0
    }
  },
  "doi": "10.13026/C2X676",
  "epochs": 39835,
  "features": "1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a",
  "index": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "license": "ODC-By 1.0",
  "limits": "Secondary analysis of the same 44 nights. Selection uses retained epochs only. Intervals condition on fixed models. No human review or clinical use was evaluated.",
  "means": {
    "disagreement": {
      "coverage": 0.24076213497210794,
      "yield": 0.5591848426304116
    },
    "margin": {
      "coverage": 0.2327064222022881,
      "yield": 0.5444750179295316
    },
    "uniform": {
      "coverage": 0.09947950074622244,
      "yield": 0.2422543888497666
    }
  },
  "nights": 44,
  "people": 22,
  "protocol": "31ecb71b82ce1992735dfc10e6414b3a18fd0190",
  "schema": "cerebro-sleep-review-budget-v1",
  "stages": [
    "W",
    "1",
    "2",
    "3+4",
    "R"
  ],
  "total": {
    "common": {
      "found": 1284,
      "selected": 2192
    },
    "disagreement": {
      "found": 2207,
      "missed": 7443,
      "selected": 3963
    },
    "epochs": 39835,
    "errors": 9650,
    "margin": {
      "found": 2157,
      "missed": 7493,
      "selected": 3963
    },
    "uniform": {
      "expectedFound": 960.1538591184157,
      "expectedSelected": 3963.0
    }
  },
  "trailingSeconds": 430
};
