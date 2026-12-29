// Exact UTF-8 aggregate in docs/DALLAS-FORECAST-RESULTS.json including its terminal newline.
export const dallasReportText = `{
  "allocation": {
    "development": {
      "ageOrInterval": 0,
      "assigned": 278,
      "eligible": 154,
      "incompleteMeasures": 124
    },
    "evaluation": {
      "ageOrInterval": 0,
      "assigned": 186,
      "eligible": 108,
      "incompleteMeasures": 78
    },
    "roster": 464
  },
  "codeSha256": {
    "dallas_forecast.py": "ca1c5e5535f775b53fe495a853584587216b2babddbb16cbaef153e67696400b",
    "dallas_source.py": "151594a96181460868173f60b0aabc865f561156a9037997e3acef6d2dccbc19",
    "dallas_tables.py": "0493c98ca897499351f430a0ff7f32bdaf846affc1a893ac16089f86787f8297"
  },
  "coverage": {
    "baselineIntracranial": {
      "conflict": 0,
      "invalid": 0,
      "missingBaseline": 0,
      "nonreturn": 0,
      "unavailable": 0,
      "uncertain": 0,
      "usable": 464
    },
    "developmentEligibleW3": {
      "C": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 55,
        "unavailable": 0,
        "uncertain": 0,
        "usable": 99
      },
      "H": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 53,
        "unavailable": 11,
        "uncertain": 0,
        "usable": 90
      },
      "bothUsable": 89,
      "reportedReturnFlagsDiffer": 2
    },
    "evaluationEligibleW3": {
      "C": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 34,
        "unavailable": 0,
        "uncertain": 0,
        "usable": 74
      },
      "H": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 32,
        "unavailable": 7,
        "uncertain": 0,
        "usable": 69
      },
      "bothUsable": 67,
      "reportedReturnFlagsDiffer": 2
    },
    "usableW1AndW3WithoutW2": {
      "C": 10,
      "H": 14
    },
    "usableW3AfterW2Nonreturn": {
      "C": 7,
      "H": 6
    },
    "wave1": {
      "C": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 0,
        "unavailable": 38,
        "uncertain": 0,
        "usable": 426
      },
      "H": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 0,
        "unavailable": 0,
        "uncertain": 0,
        "usable": 464
      },
      "bothUsable": 426,
      "reportedReturnFlagsDiffer": 0
    },
    "wave2": {
      "C": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 127,
        "unavailable": 15,
        "uncertain": 0,
        "usable": 322
      },
      "H": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 127,
        "unavailable": 42,
        "uncertain": 0,
        "usable": 295
      },
      "bothUsable": 289,
      "reportedReturnFlagsDiffer": 0
    },
    "wave3": {
      "C": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 249,
        "unavailable": 2,
        "uncertain": 0,
        "usable": 213
      },
      "H": {
        "conflict": 0,
        "invalid": 0,
        "missingBaseline": 0,
        "nonreturn": 240,
        "unavailable": 34,
        "uncertain": 0,
        "usable": 190
      },
      "bothUsable": 183,
      "reportedReturnFlagsDiffer": 9
    }
  },
  "design": {
    "drawsPerOutcome": 5000,
    "horizonYears": 4.5,
    "penalty": 10,
    "rng": "PCG64",
    "seeds": {
      "C": 4856001,
      "H": 4856002
    },
    "units": {
      "C": "words",
      "H": "parts per thousand of baseline intracranial volume"
    }
  },
  "inventory": {
    "Episodic Memory-W1": {
      "fields": [
        "S#",
        "Wave",
        "HasData",
        "HopDelayRcll15"
      ],
      "rows": 464,
      "unmatchedRoster": 0,
      "unmatchedWorkbook": 0
    },
    "Episodic Memory-W2": {
      "fields": [
        "S#",
        "Wave",
        "HasData",
        "HopDelayRcll15"
      ],
      "rows": 464,
      "unmatchedRoster": 0,
      "unmatchedWorkbook": 0
    },
    "Episodic Memory-W3": {
      "fields": [
        "S#",
        "Wave",
        "HasData",
        "HopDelayRcll15"
      ],
      "rows": 464,
      "unmatchedRoster": 0,
      "unmatchedWorkbook": 0
    },
    "GlobalVariables-W1": {
      "fields": [
        "S#",
        "Wave",
        "HasData",
        "TotalIntracranialVol"
      ],
      "rows": 464,
      "unmatchedRoster": 0,
      "unmatchedWorkbook": 0
    },
    "SubcorticalVolume-W1": {
      "fields": [
        "S#",
        "Wave",
        "HasData",
        "LhHippocampusVol",
        "RhHippocampusVol"
      ],
      "rows": 464,
      "unmatchedRoster": 0,
      "unmatchedWorkbook": 0
    },
    "SubcorticalVolume-W2": {
      "fields": [
        "S#",
        "Wave",
        "HasData",
        "LhHippocampusVol",
        "RhHippocampusVol"
      ],
      "rows": 464,
      "unmatchedRoster": 0,
      "unmatchedWorkbook": 0
    },
    "SubcorticalVolume-W3": {
      "fields": [
        "S#",
        "Wave",
        "HasData",
        "LhHippocampusVol",
        "RhHippocampusVol"
      ],
      "rows": 464,
      "unmatchedRoster": 0,
      "unmatchedWorkbook": 0
    },
    "rosterFields": [
      "participant_id",
      "AgeCog_W1",
      "AgeCog_W2",
      "CogW1toW2",
      "MRIW1toW2",
      "CogW2toW3",
      "MRIW2toW3"
    ]
  },
  "originalCheck": {
    "linkedForecasts": "blocked",
    "matchingHeaders": {
      "WorkingMemory_W1": 0,
      "WorkingMemory_W2": 0,
      "WorkingMemory_W3": 0
    },
    "reason": "The named episodic file duplicates the working-memory object.",
    "required": "HopDelayRcll15"
  },
  "outcomes": {
    "C": {
      "contrasts": [
        {
          "ci95": [
            0.8441526427,
            1.581852408
          ],
          "delta": 1.215105725,
          "fullGroupBounds": [
            0.2586379519,
            1.406506931
          ],
          "left": "personalSlope",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.2564498785,
            0.08037908288
          ],
          "delta": -0.08211516118,
          "fullGroupBounds": [
            -0.1510246678,
            0.03849648395
          ],
          "left": "groupSlope",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.4996226494,
            0.3151826086
          ],
          "delta": -0.1323766165,
          "fullGroupBounds": [
            -0.5113187884,
            0.3299137954
          ],
          "left": "sameMeasure",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.492658197,
            0.329151242
          ],
          "delta": -0.1303256305,
          "fullGroupBounds": [
            -0.509537576,
            0.3309431934
          ],
          "left": "bothMeasures",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.05435836911,
            0.1035223654
          ],
          "delta": 0.002050986014,
          "fullGroupBounds": [
            -0.001338335427,
            0.004148945891
          ],
          "left": "bothMeasures",
          "right": "sameMeasure"
        }
      ],
      "issued": 108,
      "medianYears": 5.305,
      "missing": 34,
      "observed": 74,
      "observedWithInterval": 74,
      "rules": {
        "bothMeasures": {
          "ci95": [
            1.367235674,
            2.040282858
          ],
          "mae": 1.653458153,
          "signedError": 0.5155136858
        },
        "groupSlope": {
          "ci95": [
            1.378047835,
            2.037973707
          ],
          "mae": 1.701668623,
          "signedError": 0.684504907
        },
        "persistence": {
          "ci95": [
            1.459459459,
            2.108108108
          ],
          "mae": 1.783783784,
          "signedError": 1.0
        },
        "personalSlope": {
          "ci95": [
            2.470878949,
            3.526873246
          ],
          "mae": 2.998889509,
          "signedError": 1.014972185
        },
        "sameMeasure": {
          "ci95": [
            1.366178109,
            2.030764428
          ],
          "mae": 1.651407167,
          "signedError": 0.5112184432
        }
      },
      "status": "scored",
      "wave2Means": {
        "missing": 4.441176471,
        "observed": 5.581081081
      }
    },
    "H": {
      "contrasts": [
        {
          "ci95": [
            0.03715590842,
            0.2312374858
          ],
          "delta": 0.1315911586,
          "fullGroupBounds": [
            -0.09166698644,
            0.2598112447
          ],
          "left": "personalSlope",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.1049324444,
            0.001013180569
          ],
          "delta": -0.0559482303,
          "fullGroupBounds": [
            -0.1210424433,
            0.04955303796
          ],
          "left": "groupSlope",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.1272364882,
            -0.0108528535
          ],
          "delta": -0.07610129999,
          "fullGroupBounds": [
            -0.1583914805,
            0.06115093047
          ],
          "left": "sameMeasure",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.1241953702,
            -0.01312774635
          ],
          "delta": -0.07464388594,
          "fullGroupBounds": [
            -0.162666019,
            0.06728772034
          ],
          "left": "bothMeasures",
          "right": "persistence"
        },
        {
          "ci95": [
            -0.01690390868,
            0.02200091254
          ],
          "delta": 0.001457414052,
          "fullGroupBounds": [
            -0.01524124667,
            0.01710349796
          ],
          "left": "bothMeasures",
          "right": "sameMeasure"
        }
      ],
      "issued": 108,
      "medianYears": 5.08,
      "missing": 39,
      "observed": 69,
      "observedWithInterval": 69,
      "rules": {
        "bothMeasures": {
          "ci95": [
            0.2144114123,
            0.3147934714
          ],
          "mae": 0.2564068771,
          "signedError": 0.01642144068
        },
        "groupSlope": {
          "ci95": [
            0.226835305,
            0.3321960476
          ],
          "mae": 0.2751025328,
          "signedError": 0.0009948677577
        },
        "persistence": {
          "ci95": [
            0.2698673146,
            0.3951338003
          ],
          "mae": 0.3310507631,
          "signedError": 0.2372039957
        },
        "personalSlope": {
          "ci95": [
            0.3634749733,
            0.5731116866
          ],
          "mae": 0.4626419217,
          "signedError": 0.06261268679
        },
        "sameMeasure": {
          "ci95": [
            0.2132679116,
            0.3147252901
          ],
          "mae": 0.2549494631,
          "signedError": 0.005363423019
        }
      },
      "status": "scored",
      "wave2Means": {
        "missing": 4.882886553,
        "observed": 5.034435538
      }
    }
  },
  "pointCheckMaxError": {
    "C": 3.552713679e-15,
    "H": 8.881784197e-16
  },
  "protocols": {
    "DALLAS-FORECAST-AMENDMENT.md": {
      "revision": "ab97b0eda5ca8f45fa85d56f82ad9898014858f3",
      "sha256": "de0c552d1d26f6932d2cbc576ab159eb164f4bc3d1e0c0def60923006968e8bc"
    },
    "DALLAS-FORECAST-PLAN.md": {
      "revision": "1838748aa98205268cb2b267272062dc2636ee05",
      "sha256": "f5f04187985d32ec852bbef00772bc1859e3d36d8f4bf2ec82c52a38f4f13c8c"
    }
  },
  "schema": "cerebro.dallas-forward.v1",
  "software": {
    "numpy": "2.2.6",
    "python": "3.12.16"
  },
  "source": {
    "citation": "10.1038/s41597-025-04847-7",
    "correction": {
      "doi": "10.18112/openneuro.ds004856.v1.2.0",
      "file": "cognition/Construct4_EpisodicMemory.xlsx",
      "revision": "27484dafb59c66bd625932d4ca5299cda0c54b68"
    },
    "license": "CC0-1.0",
    "original": {
      "doi": "10.18112/openneuro.ds004856.v1.3.0",
      "revision": "077d0a4e4f32b7c18e3628893a96708ef24e1178"
    },
    "study": "Dallas Lifespan Brain Study",
    "verifiedObjects": {
      "1.2.0-Construct4_EpisodicMemory.pointer": {
        "bytes": 201,
        "sha256": "5e9971fb1091d22ddd6f424fb9e88e179746d8bba1becdb062c75d2d1680212d"
      },
      "1.2.0-Construct4_EpisodicMemory.xlsx": {
        "bytes": 614666,
        "sha256": "55c5ed9a82b56c2184b3117cc9f9f60de763473c7b86aa29fe977c5cf44715e2"
      },
      "1.2.0-dataset_description.json": {
        "bytes": 1221,
        "sha256": "cb93b5655baf097ef7d13b9b1ed3c482979dd7dc9763f61fe3bdd96d5b4eb3e7"
      },
      "README": {
        "bytes": 20685,
        "sha256": "c48a1c5be7804ec57dd8f2747100fd12b84688d13b832ecf9fd633f81454ffab"
      },
      "dataset_description.json": {
        "bytes": 1409,
        "sha256": "9f876cd42d97aece654c40b5ee55a4ea6aae56c605dececb11491968bc9f5d63"
      },
      "derivatives/brainsummary/Template_Structural_MRI.xlsx": {
        "bytes": 2653261,
        "sha256": "4de326963652a08a8b0ca5c2d9c2828b464ac10d6b279941faeee30a53b1b94f"
      },
      "derivatives/cognition/Construct4_EpisodicMemory.xlsx": {
        "bytes": 658773,
        "sha256": "6760fa7b5901e9ba931755b47a7c75b806dc607f1de19b8275a9c6e791953bec"
      },
      "participants.json": {
        "bytes": 6958,
        "sha256": "d148d7f5c39669b33ac8fd747da6effc89a92780bc4e4392c4cf8ea3f3ab24ce"
      },
      "participants.tsv": {
        "bytes": 65202,
        "sha256": "d739c81d5728d2f2968f30dfcaeef1320f1f3d435f2c42ea26be2286ca239c75"
      }
    }
  }
}
`;
