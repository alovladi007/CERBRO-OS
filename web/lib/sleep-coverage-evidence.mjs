// Published aggregate bytes only, including the final LF.
export const sleepCoverageText = String.raw`{
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "audit": {
    "amplitude": 2856,
    "epochs": 45446,
    "movement": 83,
    "unknown": 2672
  },
  "bootstrap": {
    "draws": 10000,
    "seed": 824,
    "unit": "intact participant pair"
  },
  "channels": [
    "EEG Fpz-Cz",
    "EEG Pz-Oz",
    "EOG horizontal"
  ],
  "doi": "10.13026/C2X676",
  "equalPersonGain": {
    "allRatedOuterBounds": [
      -0.0610210324193534,
      0.08855289220582065
    ],
    "anchoredRetainedTerm": [
      0.0043986406633239805,
      0.02245134381099961
    ],
    "directRetainedTerm": [
      0.005080515975467643,
      0.025692291774943664
    ],
    "meanExcludedShare": 0.06610154839482105,
    "retainedGain": 0.014755745417965744
  },
  "indexSha256": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "license": "ODC-By 1.0",
  "limits": "Historical gate and ratings. Fractions use rated denominators for loss. Crossed links share recordings. No treatment or clinical inference. Hypothetical all-rated outer bounds need not be attainable. No excluded predictions or individual results.",
  "lossRate": {
    "interval": [
      0.04908676071759943,
      0.08771391667442706
    ],
    "value": 0.06689934646646835
  },
  "manifestSha256": "262cff000c68ee093b2a623872a02a4978ac2bd2441b5913573c6b90ec73a507",
  "microvoltLimits": [
    1,
    1000
  ],
  "netDeficitToCancel": {
    "count": 644,
    "shareOfExcluded": 0.22549019607843138
  },
  "nights": 44,
  "operatorSha256": "910f02f8d8bee704ce351d20d99e95120cc653f9ce0ac43388cffca7414902fd",
  "patterns": {
    "complete": {
      "both": 2585,
      "eegOnly": 448,
      "eogOnly": 2253,
      "high": [
        281,
        668,
        2601
      ],
      "low": [
        2237,
        2236,
        2237
      ],
      "masks": [
        40160,
        53,
        367,
        28,
        2253,
        76,
        148,
        2361
      ]
    },
    "rated": {
      "both": 339,
      "eegOnly": 417,
      "eogOnly": 2100,
      "high": [
        216,
        570,
        2364
      ],
      "low": [
        75,
        74,
        75
      ],
      "masks": [
        39835,
        50,
        343,
        24,
        2100,
        62,
        122,
        155
      ]
    }
  },
  "people": 22,
  "planSha256": "d82a23fbdfa2b9a2c292d1bd0b067ea50fc2722e4542d3ac9fbea8a11bf22ef3",
  "pooledAgreement": {
    "combined": {
      "allRatedBounds": [
        0.7070576936590851,
        0.7739570401255534
      ],
      "correct": 30185,
      "retainedRate": 0.7577507217271244
    },
    "eeg": {
      "allRatedBounds": [
        0.6919725469068422,
        0.7588718933733105
      ],
      "correct": 29541,
      "retainedRate": 0.741584034140831
    },
    "gain": {
      "allRatedBounds": [
        -0.05181419971422548,
        0.08198449321871121
      ],
      "net": 644,
      "retainedRate": 0.01616668758629346
    }
  },
  "protocol": "9aae8bc4b637844dee83be738d39fc8010d762ec",
  "rated": 42691,
  "recurrence": {
    "both": 22,
    "difference": {
      "interval": [
        0.0035020232810027826,
        0.020393607041537615
      ],
      "value": 0.011195702209490253
    },
    "exactlyOne": 0,
    "matchedMinimum": {
      "interval": [
        0.035223376790457346,
        0.06779500359882269
      ],
      "value": 0.05032249362336461
    },
    "matchedPairs": 22,
    "mismatchedMinimum": {
      "interval": [
        0.0278929188794971,
        0.05219180368062468
      ],
      "value": 0.03912679141387436
    },
    "mismatchedPairs": 462,
    "neither": 0
  },
  "retained": 39835,
  "schema": "cerebro-sleep-coverage-v1",
  "stageResults": [
    {
      "agreement": {
        "combined": {
          "allRatedBounds": [
            0.4151028713542844,
            0.6977164820257744
          ],
          "correct": 1836,
          "retainedRate": 0.5786322092656792
        },
        "eeg": {
          "allRatedBounds": [
            0.5001130454442686,
            0.7827266561157585
          ],
          "correct": 2212,
          "retainedRate": 0.6971320516861015
        },
        "gain": {
          "allRatedBounds": [
            -0.3676237847614741,
            0.19760343658150575
          ],
          "net": -376,
          "retainedRate": -0.11849984242042232
        }
      },
      "excluded": 1250,
      "lossRate": {
        "interval": [
          0.216640183247248,
          0.36538105344395133
        ],
        "value": 0.28261361067148993
      },
      "rated": 4423,
      "ratedShare": 0.10360497528753133,
      "retained": 3173,
      "retainedShare": 0.07965357098029371
    },
    {
      "agreement": {
        "combined": {
          "allRatedBounds": [
            0.30988228852997535,
            0.3826991513824254
          ],
          "correct": 1132,
          "retainedRate": 0.33421907292589315
        },
        "eeg": {
          "allRatedBounds": [
            0.31864221188064606,
            0.3914590747330961
          ],
          "correct": 1164,
          "retainedRate": 0.3436669619131975
        },
        "gain": {
          "allRatedBounds": [
            -0.08157678620312073,
            0.06405693950177936
          ],
          "net": -32,
          "retainedRate": -0.0094478889873044
        }
      },
      "excluded": 266,
      "lossRate": {
        "interval": [
          0.037472955872147606,
          0.12083677834804595
        ],
        "value": 0.07281686285245004
      },
      "rated": 3653,
      "ratedShare": 0.08556838677941486,
      "retained": 3387,
      "retainedShare": 0.08502573114095645
    },
    {
      "agreement": {
        "combined": {
          "allRatedBounds": [
            0.7953251725353886,
            0.808120497707924
          ],
          "correct": 15788,
          "retainedRate": 0.8056335153339796
        },
        "eeg": {
          "allRatedBounds": [
            0.7903380182358571,
            0.8031333434083925
          ],
          "correct": 15689,
          "retainedRate": 0.8005817216920957
        },
        "gain": {
          "allRatedBounds": [
            -0.007808170873003879,
            0.0177824794720669
          ],
          "net": 99,
          "retainedRate": 0.0050517936418839615
        }
      },
      "excluded": 254,
      "lossRate": {
        "interval": [
          0.005901115606169149,
          0.022826548710107832
        ],
        "value": 0.012795325172535389
      },
      "rated": 19851,
      "ratedShare": 0.4649926213956103,
      "retained": 19597,
      "retainedShare": 0.49195431153508223
    },
    {
      "agreement": {
        "combined": {
          "allRatedBounds": [
            0.8726422447388932,
            0.8787217459080281
          ],
          "correct": 5598,
          "retainedRate": 0.8779799247176914
        },
        "eeg": {
          "allRatedBounds": [
            0.8629773967264225,
            0.8690568978955573
          ],
          "correct": 5536,
          "retainedRate": 0.8682559598494354
        },
        "gain": {
          "allRatedBounds": [
            0.0035853468433359316,
            0.01574434918160561
          ],
          "net": 62,
          "retainedRate": 0.00972396486825596
        }
      },
      "excluded": 39,
      "lossRate": {
        "interval": [
          0.0033153443297898925,
          0.009082235480243967
        ],
        "value": 0.00607950116913484
      },
      "rated": 6415,
      "ratedShare": 0.1502658639994378,
      "retained": 6376,
      "retainedShare": 0.16006024852516632
    },
    {
      "agreement": {
        "combined": {
          "allRatedBounds": [
            0.6984069948496826,
            0.8238112348784286
          ],
          "correct": 5831,
          "retainedRate": 0.798548342919748
        },
        "eeg": {
          "allRatedBounds": [
            0.5916876272607497,
            0.7170918672894957
          ],
          "correct": 4940,
          "retainedRate": 0.6765269789098877
        },
        "gain": {
          "allRatedBounds": [
            -0.018684872439813153,
            0.23212360761767875
          ],
          "net": 891,
          "retainedRate": 0.12202136400986031
        }
      },
      "excluded": 1047,
      "lossRate": {
        "interval": [
          0.07765048384895998,
          0.18714460236361263
        ],
        "value": 0.12540424002874595
      },
      "rated": 8349,
      "ratedShare": 0.19556815253800566,
      "retained": 7302,
      "retainedShare": 0.18330613781850133
    }
  ],
  "stages": [
    "W",
    "1",
    "2",
    "3+4",
    "R"
  ],
  "tolerance": 1e-09,
  "totalVariation": {
    "interval": [
      0.027055946931195764,
      0.049432760436825665
    ],
    "value": 0.036756074665200394
  },
  "trailingSeconds": 430,
  "transferProtocol": "bf91c130c4e16f5bf11f0f6bcbd38e94789e7b6c",
  "transferSha256": "8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990"
}
`;
