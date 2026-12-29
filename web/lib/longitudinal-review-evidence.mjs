export const LONGITUDINAL_EVIDENCE = {
  "coverage": {
    "negativeTimeRows": 12,
    "outsideWindowRows": 2036,
    "personDays": 646,
    "retainedRows": 3827,
    "sourceRows": 5875,
    "visits": 126
  },
  "report": {
    "aligned": null,
    "developmentPeople": 21,
    "evaluationPeople": 21,
    "horizon": 180,
    "limitations": "Complete cases may be selected. Missing visits, identity aliases, prior exposure and external validity cannot be verified. Aggregate counts can be sensitive. Research only.",
    "method": "Each person contributes once per estimate. Paired changes use observed endpoints. Forecasts use only the first two visits and target the scheduled final day.",
    "outcomes": {
      "value": {
        "development": {
          "absentFinal": 0,
          "baseline": 21,
          "baselineByRetention": null,
          "blankFinal": 0,
          "change": {
            "interval95": [
              -1.2557297884876775,
              0.8380869313448193
            ],
            "mean": -0.20882142857142907,
            "n": 21
          },
          "changePer30Days": {
            "interval95": [
              -0.2562597341808334,
              0.1582322607173225
            ],
            "mean": -0.04901373673175545,
            "n": 21
          },
          "noBaseline": 0,
          "pairedDays": 150.21428571428572,
          "returnedAfterGap": 0,
          "windows": [
            {
              "absent": 0,
              "blank": 0,
              "measured": 21
            },
            {
              "absent": 0,
              "blank": 0,
              "measured": 21
            },
            {
              "absent": 0,
              "blank": 0,
              "measured": 21
            }
          ]
        },
        "evaluation": {
          "absentFinal": 0,
          "baseline": 21,
          "baselineByRetention": null,
          "blankFinal": 0,
          "change": {
            "interval95": [
              -0.217284918681794,
              1.7872134901103647
            ],
            "mean": 0.7849642857142853,
            "n": 21
          },
          "changePer30Days": {
            "interval95": [
              -0.04685593754470049,
              0.3575541878144891
            ],
            "mean": 0.1553491251348943,
            "n": 21
          },
          "noBaseline": 0,
          "pairedDays": 149.85714285714286,
          "returnedAfterGap": 0,
          "windows": [
            {
              "absent": 0,
              "blank": 0,
              "measured": 21
            },
            {
              "absent": 0,
              "blank": 0,
              "measured": 21
            },
            {
              "absent": 0,
              "blank": 0,
              "measured": 21
            }
          ]
        },
        "forecast": {
          "eligible": 21,
          "evaluated": 21,
          "meanDailyTrainingSlope": 0.001956052508789396,
          "missingFinal": 0,
          "persistenceMae": 0.9512619047619046,
          "personalMae": 1.8693041146297826,
          "personalMinusPersistence": {
            "interval95": [
              -0.06404114788802173,
              1.9001255676237778
            ],
            "mean": 0.9180422098678781,
            "n": 21
          },
          "pooledMae": 0.9403790795408513,
          "pooledMinusPersistence": {
            "interval95": [
              -0.09348658082953147,
              0.07172093038742468
            ],
            "mean": -0.010882825221053391,
            "n": 21
          },
          "trainingPeople": 21
        }
      }
    },
    "rows": 126,
    "schema": "cerebro-longitudinal-v1",
    "uncertainty": "95% Student intervals across independent people, conditional on the fitted development slope. No interval for fewer than ten or zero variance. No means below five.",
    "windows": [
      [
        0,
        30
      ],
      [
        60,
        120
      ],
      [
        150,
        210
      ]
    ]
  },
  "source": {
    "adaptation": "HNR medians within person-day, then medians across days in each visit window. Interpolated UPDRS scores excluded.",
    "archiveSha256": "2f82bb0ef96fa7d8d7edf4d97b89173e07c2cca7723440a64bc38918a83345df",
    "credit": "Tsanas A and Little M (2009), UCI Machine Learning Repository",
    "doi": "https://doi.org/10.24432/C5ZS3N",
    "license": "CC BY 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "tableSha256": "f2c7d5025dec4e92e7feae367a5f7ccf58789a10ac6b54bdf15976c599f9dd39",
    "title": "Parkinsons Telemonitoring"
  }
};
