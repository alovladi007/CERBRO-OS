// Exact group report from docs/NEONATAL-REVIEW-RESULTS.json with its final LF.
export const neonatalReviewText = `{
  "attribution": "Stevenson, Tapani, Lauronen and Vanhatalo. Zenodo v4. Aggregated three-reader annotations.",
  "bootstrap": {
    "draws": 10000,
    "percentiles": [
      0.025,
      0.975
    ],
    "seed": 2609,
    "tolerance": 1e-10,
    "unit": "recording"
  },
  "budgets": [
    {
      "byAgreedLabel": [
        {
          "dissent": 23230,
          "eligible": 1010179,
          "matched": 1165.2758993921766,
          "proximity": 3232.6807225268826,
          "reverse": 1030.2062044488505,
          "reviewed": 43782.86782126758,
          "uniform": 1161.5
        },
        {
          "dissent": 11353,
          "eligible": 129130,
          "matched": 1722.349622360974,
          "proximity": 2781.4497880063846,
          "reverse": 1945.7229286966558,
          "reviewed": 13182.58217873242,
          "uniform": 567.65
        }
      ],
      "emptyPairs": 0,
      "fractionalPairs": 236,
      "noSplitPairs": 77,
      "percent": 5,
      "pooledCoverage": {
        "matched": 0.08349841025223811,
        "proximity": 0.17390424516477077,
        "reverse": 0.08605179230100067,
        "uniform": 0.05
      },
      "pooledYield": {
        "matched": 0.050690822625874994,
        "proximity": 0.10557505488911731,
        "reverse": 0.05224094838442435,
        "uniform": 0.030354363917076056
      },
      "primary": false,
      "recording": {
        "gainOverMatched": {
          "interval": [
            0.04114946856806742,
            0.07049283232056944
          ],
          "mean": 0.05569838286417584
        },
        "gainOverReverse": {
          "interval": [
            0.03995249555219833,
            0.07201818622371255
          ],
          "mean": 0.05577777664823454
        },
        "gainOverUniform": {
          "interval": [
            0.05546834153657312,
            0.09763946526108495
          ],
          "mean": 0.07610126198151676
        },
        "matched": {
          "interval": [
            0.03940436226067902,
            0.0772284883835848
          ],
          "mean": 0.05742827994988932
        },
        "proximity": {
          "interval": [
            0.08286831297163769,
            0.14457584254936984
          ],
          "mean": 0.11312666281406523
        },
        "reverse": {
          "interval": [
            0.03979829949545746,
            0.07648200142893216
          ],
          "mean": 0.05734888616583065
        },
        "uniform": {
          "interval": [
            0.022963337752869455,
            0.05338530574606781
          ],
          "mean": 0.03702540083254841
        }
      },
      "totals": {
        "dissent": 34583,
        "eligible": 1139309,
        "matched": 2887.6255217531507,
        "proximity": 6014.130510533268,
        "reverse": 2975.929133145506,
        "reviewed": 56965.45,
        "uniform": 1729.15
      }
    },
    {
      "byAgreedLabel": [
        {
          "dissent": 23230,
          "eligible": 1010179,
          "matched": 2325.3354323152225,
          "proximity": 5474.77836934485,
          "reverse": 2004.4617998889526,
          "reviewed": 89122.08491919094,
          "uniform": 2323.0
        },
        {
          "dissent": 11353,
          "eligible": 129130,
          "matched": 2868.933898007306,
          "proximity": 4306.037893573458,
          "reverse": 3159.619906879674,
          "reviewed": 24808.81508080907,
          "uniform": 1135.3
        }
      ],
      "emptyPairs": 0,
      "fractionalPairs": 236,
      "noSplitPairs": 77,
      "percent": 10,
      "pooledCoverage": {
        "matched": 0.15019718735571028,
        "proximity": 0.2828215094965245,
        "reverse": 0.14932428380327406,
        "uniform": 0.1
      },
      "pooledYield": {
        "matched": 0.04559140084316484,
        "proximity": 0.08584867022834287,
        "reverse": 0.04532643652221326,
        "uniform": 0.030354363917076056
      },
      "primary": true,
      "recording": {
        "gainOverMatched": {
          "interval": [
            0.030830850918765248,
            0.054399346320350685
          ],
          "mean": 0.04238893486442025
        },
        "gainOverReverse": {
          "interval": [
            0.03130484595749424,
            0.057389837528008546
          ],
          "mean": 0.043911344524989813
        },
        "gainOverUniform": {
          "interval": [
            0.04150103618810374,
            0.07346147072768376
          ],
          "mean": 0.05733533436262362
        },
        "matched": {
          "interval": [
            0.0350439478460618,
            0.07088115436603139
          ],
          "mean": 0.05197180033075179
        },
        "proximity": {
          "interval": [
            0.0679017363454831,
            0.12219350558375952
          ],
          "mean": 0.09436073519517203
        },
        "reverse": {
          "interval": [
            0.03391115889018123,
            0.06865285107765798
          ],
          "mean": 0.05044939067018222
        },
        "uniform": {
          "interval": [
            0.022963337752869455,
            0.05338530574606781
          ],
          "mean": 0.03702540083254841
        }
      },
      "totals": {
        "dissent": 34583,
        "eligible": 1139309,
        "matched": 5194.269330322529,
        "proximity": 9780.816262918308,
        "reverse": 5164.081706768627,
        "reviewed": 113930.9,
        "uniform": 3458.3
      }
    },
    {
      "byAgreedLabel": [
        {
          "dissent": 23230,
          "eligible": 1010179,
          "matched": 4659.527847811201,
          "proximity": 8635.170488685335,
          "reverse": 4088.173555402298,
          "reviewed": 183943.19189703316,
          "uniform": 4646.0
        },
        {
          "dissent": 11353,
          "eligible": 129130,
          "matched": 4666.115070201533,
          "proximity": 6130.711847004996,
          "reverse": 4988.594220032515,
          "reviewed": 43918.60810296684,
          "uniform": 2270.6
        }
      ],
      "emptyPairs": 0,
      "fractionalPairs": 230,
      "noSplitPairs": 77,
      "percent": 20,
      "pooledCoverage": {
        "matched": 0.2696597437472959,
        "proximity": 0.4269693877249033,
        "reverse": 0.26246328471893166,
        "uniform": 0.2
      },
      "pooledYield": {
        "matched": 0.04092674997745447,
        "proximity": 0.0648019208822643,
        "reverse": 0.03983453029614799,
        "uniform": 0.030354363917076056
      },
      "primary": false,
      "recording": {
        "gainOverMatched": {
          "interval": [
            0.01824832053410783,
            0.035265827144627136
          ],
          "mean": 0.02657590916492921
        },
        "gainOverReverse": {
          "interval": [
            0.019685460132870036,
            0.03862715334108167
          ],
          "mean": 0.028841793149989633
        },
        "gainOverUniform": {
          "interval": [
            0.025805735052152612,
            0.0485157102294749
          ],
          "mean": 0.03690697673573558
        },
        "matched": {
          "interval": [
            0.031018529341565886,
            0.06571908812803687
          ],
          "mean": 0.04735646840335477
        },
        "proximity": {
          "interval": [
            0.05101255509600013,
            0.09878197231219611
          ],
          "mean": 0.07393237756828397
        },
        "reverse": {
          "interval": [
            0.028875188237034412,
            0.0631289614435682
          ],
          "mean": 0.045090584418294374
        },
        "uniform": {
          "interval": [
            0.022963337752869455,
            0.05338530574606781
          ],
          "mean": 0.03702540083254842
        }
      },
      "totals": {
        "dissent": 34583,
        "eligible": 1139309,
        "matched": 9325.642918012734,
        "proximity": 14765.88233569033,
        "reverse": 9076.767775434813,
        "reviewed": 227861.8,
        "uniform": 6916.6
      }
    }
  ],
  "coverage": {
    "complete": 402825,
    "csvDataCells": 3653592,
    "csvPaddingCells": 2445117,
    "incomplete": 0,
    "missingRatings": [
      0,
      0,
      0
    ],
    "observers": 3,
    "ratings": 1208475,
    "recordings": 79,
    "seconds": 402825
  },
  "dependencies": {
    "docs/NEONATAL-INTERVAL-PLAN.md": "097fe737b69bc6abc3774cbf52ad5d4161ce00ff77eac653768468e88b839b67",
    "docs/NEONATAL-INTERVAL-RESULTS.json": "24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7",
    "docs/NEONATAL-REVIEW-PLAN.md": "fc1de326c6737c81c93b7bb3e6e648613fa3814e2bed084a0f3b967b8df6a355",
    "scripts/neonatal_intervals.py": "a3ee929c865ce7d60784031a611078bf9ee7938c3b9440f5d826c5f581a7c48b"
  },
  "doi": "10.5281/zenodo.4940267",
  "license": "CC BY 4.0",
  "limits": "Retrospective disagreement review only. No ground truth, new reviewers or measured reading time.",
  "operatorSha256": "f46df00c9b667faf1ac37f75201bc6985fc94c7a9b7e86309695dffb0fbeaf0e",
  "pairRotations": 237,
  "policies": [
    "proximity",
    "uniform",
    "matched",
    "reverse"
  ],
  "primaryPositiveLowerBound": true,
  "protocol": "5198ddbd0d2469ec79be030ae4976eda95741f89",
  "schema": "cerebro-neonatal-review-v1",
  "sourceSha256": {
    "annotations_2017.mat": "a82a2a31e8f03565cb065c373c56901aedf4931591bf12dd3a03dea04b511ac6",
    "annotations_2017_A_fixed.csv": "5e4ad607041b5facd8aadfa5cc504e81d9d535239d1f563ce858846e7df2b6f0",
    "annotations_2017_B.csv": "444a0ad579fcaa69d1caa520a72510da9fcd31ff734d5cefbf6fb04e95977c44",
    "annotations_2017_C.csv": "f8e1075bb07aca99bc37aaa28dc0a8feffb66681384d1ccaa4a60c6934de87e1"
  },
  "versions": {
    "implementation": "CPython",
    "numericalThreads": 1,
    "packages": {
      "mne": "1.10.2",
      "numpy": "2.3.5",
      "scikit-learn": "1.8.0",
      "scipy": "1.17.0"
    },
    "python": "3.12.16"
  },
  "votes": [
    328983,
    23230,
    11353,
    39259
  ]
}
`;
