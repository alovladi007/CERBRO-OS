export const stageMix = {
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "audit": {
    "amplitude": 2856,
    "epochs": 45446,
    "movement": 83,
    "unknown": 2672
  },
  "bootstrap": {
    "draws": 10000,
    "seed": 820,
    "unit": "participant"
  },
  "crude": {
    "changeError": {
      "bootstrap95": [
        0.4130438087102451,
        0.4573294850588653
      ],
      "value": 0.4336932194004044
    },
    "crudeExcess": {
      "bootstrap95": [
        0.1927673644653376,
        0.24043452508635257
      ],
      "value": 0.21653012223171186
    },
    "stableError": {
      "bootstrap95": [
        0.19228929215366905,
        0.24500458970623723
      ],
      "value": 0.21716309716869253
    }
  },
  "doi": "10.13026/C2X676",
  "epochs": 39835,
  "features": "1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a",
  "index": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "license": "ODC-By 1.0",
  "limits": "Secondary descriptive analysis. Historical ratings define stage changes. Bounds reflect missing stable comparators. Intervals condition on the fitted model.",
  "model": "combined",
  "nights": 44,
  "people": 22,
  "protocol": "6959007574f4902e34df608f85554a77c8bc9a00",
  "schema": "cerebro-sleep-stage-mix-v1",
  "scope": "full",
  "stage": {
    "byStage": [
      {
        "changeErrors": 193,
        "changes": 429,
        "comparatorErrors": 1021,
        "comparators": 2312,
        "stable": 2316,
        "stableErrors": 1023,
        "supported": 428,
        "supportedErrors": 193,
        "supportedNights": 41,
        "supportedStrata": 41,
        "unpaired": 428,
        "unpairedErrors": 121,
        "unsupported": 1
      },
      {
        "changeErrors": 621,
        "changes": 1012,
        "comparatorErrors": 1422,
        "comparators": 2050,
        "stable": 2050,
        "stableErrors": 1422,
        "supported": 1012,
        "supportedErrors": 621,
        "supportedNights": 44,
        "supportedStrata": 44,
        "unpaired": 325,
        "unpairedErrors": 212,
        "unsupported": 0
      },
      {
        "changeErrors": 651,
        "changes": 1683,
        "comparatorErrors": 3100,
        "comparators": 17763,
        "stable": 17763,
        "stableErrors": 3100,
        "supported": 1683,
        "supportedErrors": 651,
        "supportedNights": 44,
        "supportedStrata": 44,
        "unpaired": 151,
        "unpairedErrors": 58,
        "unsupported": 0
      },
      {
        "changeErrors": 319,
        "changes": 895,
        "comparatorErrors": 457,
        "comparators": 5466,
        "stable": 5466,
        "stableErrors": 457,
        "supported": 893,
        "supportedErrors": 319,
        "supportedNights": 42,
        "supportedStrata": 42,
        "unpaired": 15,
        "unpairedErrors": 2,
        "unsupported": 2
      },
      {
        "changeErrors": 93,
        "changes": 345,
        "comparatorErrors": 1348,
        "comparators": 6446,
        "stable": 6446,
        "stableErrors": 1348,
        "supported": 345,
        "supportedErrors": 93,
        "supportedNights": 44,
        "supportedStrata": 44,
        "unpaired": 511,
        "unpairedErrors": 30,
        "unsupported": 0
      }
    ],
    "estimates": {
      "adjustedExcess": {
        "bootstrap95": [
          0.09680374625611056,
          0.16647146138256858
        ],
        "value": 0.13152108345059696
      },
      "lowerBound": {
        "bootstrap95": [
          0.0954826431720527,
          0.16507461880747568
        ],
        "value": 0.13039404458849022
      },
      "standardizedStableError": {
        "bootstrap95": [
          0.2699192319024942,
          0.33982920783498644
        ],
        "value": 0.3026483802693353
      },
      "support": {
        "bootstrap95": [
          0.9974276345545003,
          1.0
        ],
        "value": 0.9990294738429067
      },
      "supportShift": {
        "bootstrap95": [
          0.0,
          0.0012591264456936113
        ],
        "value": 0.00047624431952790225
      },
      "supportedChangeError": {
        "bootstrap95": [
          0.41346991948236733,
          0.45778304104472684
        ],
        "value": 0.43416946371993226
      },
      "supportedVsAllStable": {
        "bootstrap95": [
          0.19326798954610902,
          0.24084538207806963
        ],
        "value": 0.21700636655123973
      },
      "upperBound": {
        "bootstrap95": [
          0.09681322614383842,
          0.16626637119360016
        ],
        "value": 0.13136457074558358
      },
      "weightingShift": {
        "bootstrap95": [
          -0.11573407342253127,
          -0.055664051186906746
        ],
        "value": -0.08548528310064277
      }
    },
    "total": {
      "changeErrors": 1877,
      "changes": 4364,
      "comparatorErrors": 7348,
      "comparators": 34037,
      "stable": 34041,
      "stableErrors": 7350,
      "supported": 4361,
      "supportedErrors": 1877,
      "supportedNights": 44,
      "supportedStrata": 215,
      "unpaired": 1430,
      "unpairedErrors": 423,
      "unsupported": 3
    }
  },
  "stageQuarter": {
    "byStage": [
      {
        "changeErrors": 193,
        "changes": 429,
        "comparatorErrors": 977,
        "comparators": 2179,
        "stable": 2316,
        "stableErrors": 1023,
        "supported": 376,
        "supportedErrors": 175,
        "supportedNights": 39,
        "supportedStrata": 96,
        "unpaired": 428,
        "unpairedErrors": 121,
        "unsupported": 53
      },
      {
        "changeErrors": 621,
        "changes": 1012,
        "comparatorErrors": 1362,
        "comparators": 1984,
        "stable": 2050,
        "stableErrors": 1422,
        "supported": 987,
        "supportedErrors": 604,
        "supportedNights": 44,
        "supportedStrata": 145,
        "unpaired": 325,
        "unpairedErrors": 212,
        "unsupported": 25
      },
      {
        "changeErrors": 651,
        "changes": 1683,
        "comparatorErrors": 3098,
        "comparators": 17698,
        "stable": 17763,
        "stableErrors": 3100,
        "supported": 1683,
        "supportedErrors": 651,
        "supportedNights": 44,
        "supportedStrata": 175,
        "unpaired": 151,
        "unpairedErrors": 58,
        "unsupported": 0
      },
      {
        "changeErrors": 319,
        "changes": 895,
        "comparatorErrors": 456,
        "comparators": 5465,
        "stable": 5466,
        "stableErrors": 457,
        "supported": 857,
        "supportedErrors": 309,
        "supportedNights": 42,
        "supportedStrata": 111,
        "unpaired": 15,
        "unpairedErrors": 2,
        "unsupported": 38
      },
      {
        "changeErrors": 93,
        "changes": 345,
        "comparatorErrors": 1320,
        "comparators": 6289,
        "stable": 6446,
        "stableErrors": 1348,
        "supported": 339,
        "supportedErrors": 91,
        "supportedNights": 44,
        "supportedStrata": 150,
        "unpaired": 511,
        "unpairedErrors": 30,
        "unsupported": 6
      }
    ],
    "estimates": {
      "adjustedExcess": {
        "bootstrap95": [
          0.07991737102837497,
          0.148096185568351
        ],
        "value": 0.11418924177258623
      },
      "lowerBound": {
        "bootstrap95": [
          0.055536898029786126,
          0.11779855271688132
        ],
        "value": 0.08718454722274595
      },
      "standardizedStableError": {
        "bootstrap95": [
          0.2890337754336141,
          0.35892333729549575
        ],
        "value": 0.32227846318417686
      },
      "support": {
        "bootstrap95": [
          0.9505173340034235,
          0.9776804817749817
        ],
        "value": 0.965049440765187
      },
      "supportShift": {
        "bootstrap95": [
          -0.001629325293628775,
          0.007616131257144315
        ],
        "value": 0.0027744855563586607
      },
      "supportedChangeError": {
        "bootstrap95": [
          0.4150696473089913,
          0.4599312955421729
        ],
        "value": 0.436467704956763
      },
      "supportedVsAllStable": {
        "bootstrap95": [
          0.19514568383831207,
          0.24389277440755017
        ],
        "value": 0.21930460778807054
      },
      "upperBound": {
        "bootstrap95": [
          0.08875700559072451,
          0.15616446778250498
        ],
        "value": 0.12213510645755886
      },
      "weightingShift": {
        "bootstrap95": [
          -0.13426500258599128,
          -0.07566328315432583
        ],
        "value": -0.10511536601548431
      }
    },
    "total": {
      "changeErrors": 1877,
      "changes": 4364,
      "comparatorErrors": 7213,
      "comparators": 33615,
      "stable": 34041,
      "stableErrors": 7350,
      "supported": 4242,
      "supportedErrors": 1830,
      "supportedNights": 44,
      "supportedStrata": 677,
      "unpaired": 1430,
      "unpairedErrors": 423,
      "unsupported": 122
    }
  },
  "stages": [
    "W",
    "1",
    "2",
    "3+4",
    "R"
  ],
  "trailingSeconds": 430,
  "transferPlan": "bf91c130c4e16f5bf11f0f6bcbd38e94789e7b6c",
  "transitionPlan": "cdc3da6a38cccd5ef232b1c7391f41603b5a4868"
};
