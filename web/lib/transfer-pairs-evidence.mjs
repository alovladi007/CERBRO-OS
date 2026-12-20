// Aggregate paired counts. See docs/TRANSFER-PAIRS-PLAN.md for sources.
export const transferPairs = {
  "schema": "cerbro-transfer-pairs-v1",
  "protocol": "2601ed3a813e535deb79faaf81e02bbfc05a9413",
  "indexSha256": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
  "attribution": [
    "Schalk G (2009), PhysioNet EEGMMIDB 1.0.0, doi:10.13026/C28G6P, ODC-By 1.0",
    "Brunner et al., Graz University of Technology, BNCI 001-2014, CC BY-ND 4.0"
  ],
  "sides": [
    "left",
    "right"
  ],
  "cohorts": {
    "source": {
      "participants": 43,
      "trials": 1918,
      "comparisons": {
        "spatial-post": {
          "rows": [
            {
              "bothCorrect": 427,
              "corrected": 170,
              "lost": 128,
              "bothWrong": 246
            },
            {
              "bothCorrect": 413,
              "corrected": 124,
              "lost": 133,
              "bothWrong": 277
            }
          ],
          "changed": {
            "value": 0.28936392075078204,
            "bootstrap95": [
              0.24468291400803283,
              0.3357703305767067
            ]
          },
          "pooled": {
            "value": 0.017205422314911366,
            "bootstrap95": [
              -0.00522466039707419,
              0.040166927490871154
            ]
          },
          "balanced": {
            "value": 0.01946060631402018,
            "bootstrap95": [
              -0.003303692952161632,
              0.04264735843999187
            ]
          }
        },
        "spatial-earlySpatial": {
          "rows": [
            {
              "bothCorrect": 383,
              "corrected": 214,
              "lost": 187,
              "bothWrong": 187
            },
            {
              "bothCorrect": 313,
              "corrected": 224,
              "lost": 152,
              "bothWrong": 258
            }
          ],
          "changed": {
            "value": 0.4051094890510949,
            "bootstrap95": [
              0.3579643910331689,
              0.450156433582457
            ]
          },
          "pooled": {
            "value": 0.0516162669447341,
            "bootstrap95": [
              0.016213177237006434,
              0.08981810177799611
            ]
          },
          "balanced": {
            "value": 0.05228500549183636,
            "bootstrap95": [
              0.017444265718319203,
              0.09004316149406436
            ]
          }
        },
        "spatial-sequence": {
          "rows": [
            {
              "bothCorrect": 426,
              "corrected": 171,
              "lost": 261,
              "bothWrong": 113
            },
            {
              "bothCorrect": 426,
              "corrected": 111,
              "lost": 312,
              "bothWrong": 98
            }
          ],
          "changed": {
            "value": 0.44577685088633995,
            "bootstrap95": [
              0.42083333333333334,
              0.4707127852082417
            ]
          },
          "pooled": {
            "value": -0.15172054223149115,
            "bootstrap95": [
              -0.18385445995940283,
              -0.1178917958012905
            ]
          },
          "balanced": {
            "value": -0.1538730496480139,
            "bootstrap95": [
              -0.1866144825499781,
              -0.11971908363637664
            ]
          }
        },
        "post-pre": {
          "rows": [
            {
              "bothCorrect": 415,
              "corrected": 140,
              "lost": 147,
              "bothWrong": 269
            },
            {
              "bothCorrect": 364,
              "corrected": 182,
              "lost": 113,
              "bothWrong": 288
            }
          ],
          "changed": {
            "value": 0.3034410844629823,
            "bootstrap95": [
              0.25561755531402713,
              0.3500522466039707
            ]
          },
          "pooled": {
            "value": 0.03232533889468196,
            "bootstrap95": [
              0.0,
              0.06705160872752353
            ]
          },
          "balanced": {
            "value": 0.032682479646882194,
            "bootstrap95": [
              0.00040882287283881705,
              0.06737993581935026
            ]
          }
        }
      }
    },
    "external": {
      "participants": 9,
      "trials": 2346,
      "comparisons": {
        "spatial-post": {
          "rows": [
            {
              "bothCorrect": 484,
              "corrected": 179,
              "lost": 127,
              "bothWrong": 375
            },
            {
              "bothCorrect": 650,
              "corrected": 215,
              "lost": 143,
              "bothWrong": 173
            }
          ],
          "changed": {
            "value": 0.2830349531116795,
            "bootstrap95": [
              0.23429505037077983,
              0.32760069597935704
            ]
          },
          "pooled": {
            "value": 0.05285592497868713,
            "bootstrap95": [
              0.018462310738503587,
              0.08577326253110558
            ]
          },
          "balanced": {
            "value": 0.052266002431340455,
            "bootstrap95": [
              0.01697876442149153,
              0.08532959924025692
            ]
          }
        },
        "spatial-earlySpatial": {
          "rows": [
            {
              "bothCorrect": 449,
              "corrected": 214,
              "lost": 315,
              "bothWrong": 187
            },
            {
              "bothCorrect": 292,
              "corrected": 573,
              "lost": 108,
              "bothWrong": 208
            }
          ],
          "changed": {
            "value": 0.5157715260017051,
            "bootstrap95": [
              0.48063844926585014,
              0.5597922436476909
            ]
          },
          "pooled": {
            "value": 0.15515771526001704,
            "bootstrap95": [
              0.07767370895148698,
              0.24213219152190274
            ]
          },
          "balanced": {
            "value": 0.1506222512087499,
            "bootstrap95": [
              0.0757098302776615,
              0.23632075725972812
            ]
          }
        },
        "spatial-sequence": {
          "rows": [
            {
              "bothCorrect": 508,
              "corrected": 155,
              "lost": 376,
              "bothWrong": 126
            },
            {
              "bothCorrect": 271,
              "corrected": 594,
              "lost": 88,
              "bothWrong": 228
            }
          ],
          "changed": {
            "value": 0.5170502983802217,
            "bootstrap95": [
              0.4718453168186497,
              0.5669920141969832
            ]
          },
          "pooled": {
            "value": 0.12148337595907928,
            "bootstrap95": [
              0.04587774488264423,
              0.20706168138469444
            ]
          },
          "balanced": {
            "value": 0.11603978852040044,
            "bootstrap95": [
              0.042404958847483014,
              0.20183979405984145
            ]
          }
        },
        "post-pre": {
          "rows": [
            {
              "bothCorrect": 340,
              "corrected": 271,
              "lost": 196,
              "bothWrong": 358
            },
            {
              "bothCorrect": 454,
              "corrected": 339,
              "lost": 186,
              "bothWrong": 202
            }
          ],
          "changed": {
            "value": 0.42284739982949704,
            "bootstrap95": [
              0.37430854977608136,
              0.46353003553131983
            ]
          },
          "pooled": {
            "value": 0.09718670076726342,
            "bootstrap95": [
              0.021960015580378904,
              0.18217798425740622
            ]
          },
          "balanced": {
            "value": 0.09447181097882279,
            "bootstrap95": [
              0.022730689361807895,
              0.17720863580006396
            ]
          }
        }
      }
    }
  },
  "bootstrap": {
    "seed": 742,
    "draws": 10000,
    "unit": "participant"
  }
};
