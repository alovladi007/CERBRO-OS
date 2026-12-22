// Same-epoch aggregate counts from scripts/verify_sleep_overlap.py. See docs/SLEEP-FOREST-PAIRS.md.
export const evidence = {
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "bootstrap": {
    "draws": 10000,
    "seed": 818,
    "unit": "participant"
  },
  "doi": "10.13026/C2X676",
  "featuresSha256": "1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a",
  "license": "ODC-By 1.0",
  "protocol": "cb1c5763addb0f2a34b4c4ba34300d13d42c4fcd",
  "schema": "cerbro-sleep-pairs-v1",
  "scopes": {
    "full": {
      "combined-eeg": {
        "correctionRate": {
          "bootstrap95": [
            0.03748744394757179,
            0.04857971232379926
          ],
          "value": 0.0428547672382592
        },
        "lossRate": {
          "bootstrap95": [
            0.022343737120561362,
            0.02812883007912901
          ],
          "value": 0.025102955130148978
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.012217415234652506,
            0.023100387608890167
          ],
          "value": 0.01757069874965219
        },
        "pooledChange": {
          "bootstrap95": [
            0.012384224184886876,
            0.0233438376083014
          ],
          "value": 0.01775181210811022
        },
        "stages": [
          {
            "bothCorrect": 254284,
            "bothWrong": 15372,
            "corrected": 6021,
            "lost": 3870
          },
          {
            "bothCorrect": 7064,
            "bothWrong": 9272,
            "corrected": 3538,
            "lost": 1605
          },
          {
            "bothCorrect": 46550,
            "bothWrong": 16244,
            "corrected": 4054,
            "lost": 2262
          },
          {
            "bothCorrect": 11393,
            "bothWrong": 1170,
            "corrected": 177,
            "lost": 293
          },
          {
            "bothCorrect": 14483,
            "bothWrong": 5295,
            "corrected": 3734,
            "lost": 2235
          }
        ],
        "windows": 408916
      },
      "eeg-eog": {
        "correctionRate": {
          "bootstrap95": [
            0.10867047741868728,
            0.13359312183042216
          ],
          "value": 0.1205235305050426
        },
        "lossRate": {
          "bootstrap95": [
            0.05099579333581538,
            0.06494411477265052
          ],
          "value": 0.05774535601443817
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.04952906767044989,
            0.08017867316292077
          ],
          "value": 0.0641353511469696
        },
        "pooledChange": {
          "bootstrap95": [
            0.048990931949220454,
            0.07769145595180867
          ],
          "value": 0.06277817449060442
        },
        "stages": [
          {
            "bothCorrect": 235864,
            "bothWrong": 14083,
            "corrected": 22290,
            "lost": 7310
          },
          {
            "bothCorrect": 4498,
            "bothWrong": 8750,
            "corrected": 4171,
            "lost": 4060
          },
          {
            "bothCorrect": 35419,
            "bothWrong": 12438,
            "corrected": 13393,
            "lost": 7860
          },
          {
            "bothCorrect": 8774,
            "bothWrong": 895,
            "corrected": 2912,
            "lost": 452
          },
          {
            "bothCorrect": 10200,
            "bothWrong": 5098,
            "corrected": 6518,
            "lost": 3931
          }
        ],
        "windows": 408916
      },
      "eeg-progress": {
        "correctionRate": {
          "bootstrap95": [
            0.253579154140049,
            0.2754424682476839
          ],
          "value": 0.2641960696084281
        },
        "lossRate": {
          "bootstrap95": [
            0.039774775951701376,
            0.05802856059212539
          ],
          "value": 0.048149253147345666
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.20058367981961636,
            0.2338097707152788
          ],
          "value": 0.21725405424245986
        },
        "pooledChange": {
          "bootstrap95": [
            0.19924736430267923,
            0.23264472708844236
          ],
          "value": 0.21604681646108245
        },
        "stages": [
          {
            "bothCorrect": 214956,
            "bothWrong": 10851,
            "corrected": 43198,
            "lost": 10542
          },
          {
            "bothCorrect": 1475,
            "bothWrong": 10870,
            "corrected": 7194,
            "lost": 1940
          },
          {
            "bothCorrect": 8094,
            "bothWrong": 16977,
            "corrected": 40718,
            "lost": 3321
          },
          {
            "bothCorrect": 5418,
            "bothWrong": 806,
            "corrected": 6268,
            "lost": 541
          },
          {
            "bothCorrect": 6062,
            "bothWrong": 5684,
            "corrected": 10656,
            "lost": 3345
          }
        ],
        "windows": 408916
      }
    },
    "outside": {
      "combined-eeg": {
        "correctionRate": {
          "bootstrap95": [
            0.011984892121964288,
            0.026846426645122535
          ],
          "value": 0.018672334554539437
        },
        "lossRate": {
          "bootstrap95": [
            0.0036452193801374843,
            0.008454846900934752
          ],
          "value": 0.005770431896784779
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.00652569580485103,
            0.021699361095838098
          ],
          "value": 0.013469687556458797
        },
        "pooledChange": {
          "bootstrap95": [
            0.006229167210426422,
            0.020929627386207336
          ],
          "value": 0.01290190265775466
        },
        "stages": [
          {
            "bothCorrect": 205411,
            "bothWrong": 3887,
            "corrected": 4006,
            "lost": 1238
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          }
        ],
        "windows": 214542
      },
      "eeg-eog": {
        "correctionRate": {
          "bootstrap95": [
            0.04301620068809267,
            0.07653995586272683
          ],
          "value": 0.058342888571934634
        },
        "lossRate": {
          "bootstrap95": [
            0.012572608772031419,
            0.028149150474248576
          ],
          "value": 0.019632519506670023
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.020774211340946622,
            0.06062606361946223
          ],
          "value": 0.03945499066178809
        },
        "pooledChange": {
          "bootstrap95": [
            0.021802354029929662,
            0.05769068506915278
          ],
          "value": 0.03871036906526461
        },
        "stages": [
          {
            "bothCorrect": 194132,
            "bothWrong": 3681,
            "corrected": 12517,
            "lost": 4212
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          }
        ],
        "windows": 214542
      },
      "eeg-progress": {
        "correctionRate": {
          "bootstrap95": [
            0.08666347815482543,
            0.11202814310635344
          ],
          "value": 0.09945838110952634
        },
        "lossRate": {
          "bootstrap95": [
            0.019223496286125265,
            0.048958556268280294
          ],
          "value": 0.03200771876835305
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.037545507577962774,
            0.08058267839207298
          ],
          "value": 0.06003149809894863
        },
        "pooledChange": {
          "bootstrap95": [
            0.04300466182408082,
            0.08857232076150685
          ],
          "value": 0.06745066234117329
        },
        "stages": [
          {
            "bothCorrect": 185311,
            "bothWrong": 1026,
            "corrected": 21338,
            "lost": 6867
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          },
          {
            "bothCorrect": 0,
            "bothWrong": 0,
            "corrected": 0,
            "lost": 0
          }
        ],
        "windows": 214542
      }
    },
    "sleepContext": {
      "combined-eeg": {
        "correctionRate": {
          "bootstrap95": [
            0.06168276491341109,
            0.0779302661386378
          ],
          "value": 0.06954633850206303
        },
        "lossRate": {
          "bootstrap95": [
            0.04204483459304592,
            0.051454736234996974
          ],
          "value": 0.04644139648306872
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.014088919136602387,
            0.03162612393563155
          ],
          "value": 0.022565544565776585
        },
        "pooledChange": {
          "bootstrap95": [
            0.014561686128585641,
            0.03211471139501847
          ],
          "value": 0.02310494201899431
        },
        "stages": [
          {
            "bothCorrect": 48873,
            "bothWrong": 11485,
            "corrected": 2015,
            "lost": 2632
          },
          {
            "bothCorrect": 7064,
            "bothWrong": 9272,
            "corrected": 3538,
            "lost": 1605
          },
          {
            "bothCorrect": 46550,
            "bothWrong": 16244,
            "corrected": 4054,
            "lost": 2262
          },
          {
            "bothCorrect": 11393,
            "bothWrong": 1170,
            "corrected": 177,
            "lost": 293
          },
          {
            "bothCorrect": 14483,
            "bothWrong": 5295,
            "corrected": 3734,
            "lost": 2235
          }
        ],
        "windows": 194374
      },
      "eeg-eog": {
        "correctionRate": {
          "bootstrap95": [
            0.17458397300294787,
            0.2043143768310209
          ],
          "value": 0.18915595707244795
        },
        "lossRate": {
          "bootstrap95": [
            0.08915054244008373,
            0.11190150770678307
          ],
          "value": 0.09981273215553521
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.07186942434323952,
            0.11217644490338406
          ],
          "value": 0.09237545037863261
        },
        "pooledChange": {
          "bootstrap95": [
            0.07041673003167116,
            0.1086590816291956
          ],
          "value": 0.08934322491691274
        },
        "stages": [
          {
            "bothCorrect": 41732,
            "bothWrong": 10402,
            "corrected": 9773,
            "lost": 3098
          },
          {
            "bothCorrect": 4498,
            "bothWrong": 8750,
            "corrected": 4171,
            "lost": 4060
          },
          {
            "bothCorrect": 35419,
            "bothWrong": 12438,
            "corrected": 13393,
            "lost": 7860
          },
          {
            "bothCorrect": 8774,
            "bothWrong": 895,
            "corrected": 2912,
            "lost": 452
          },
          {
            "bothCorrect": 10200,
            "bothWrong": 5098,
            "corrected": 6518,
            "lost": 3931
          }
        ],
        "windows": 194374
      },
      "eeg-progress": {
        "correctionRate": {
          "bootstrap95": [
            0.4207564495084487,
            0.4723296649110692
          ],
          "value": 0.4460267319703253
        },
        "lossRate": {
          "bootstrap95": [
            0.059734809200911294,
            0.07230504950361273
          ],
          "value": 0.06596561268482411
        },
        "people": 78,
        "personMeanChange": {
          "bootstrap95": [
            0.37547017760378626,
            0.42897845214083585
          ],
          "value": 0.40267415369272885
        },
        "pooledChange": {
          "bootstrap95": [
            0.3500064752950346,
            0.41074990018804386
          ],
          "value": 0.3800611192855012
        },
        "stages": [
          {
            "bothCorrect": 29645,
            "bothWrong": 9825,
            "corrected": 21860,
            "lost": 3675
          },
          {
            "bothCorrect": 1475,
            "bothWrong": 10870,
            "corrected": 7194,
            "lost": 1940
          },
          {
            "bothCorrect": 8094,
            "bothWrong": 16977,
            "corrected": 40718,
            "lost": 3321
          },
          {
            "bothCorrect": 5418,
            "bothWrong": 806,
            "corrected": 6268,
            "lost": 541
          },
          {
            "bothCorrect": 6062,
            "bothWrong": 5684,
            "corrected": 10656,
            "lost": 3345
          }
        ],
        "windows": 194374
      }
    }
  },
  "stages": [
    "W",
    "1",
    "2",
    "3+4",
    "R"
  ]
};
