// Aggregate output of scripts/covariance_pca.py
export const pca = {
  "schema": "cerbro-covariance-pca-v1",
  "protocol": "571d89675ee6346830d01ad7779005add9597f11",
  "seed": 61224,
  "draws": 10000,
  "scriptSha256": "0ad331cc2b5ea3c8649ee4d371d31e9f52deb2fefeb3364d3efa2ea027bad2ca",
  "indexSha256": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
  "reductionSha256": "5cf35b76d731b4567992cb74c4fc5c2e407e799395ca5da4201a1cf8a97ea87a",
  "attribution": "Schalk G (2009), PhysioNet EEGMMIDB v1.0.0, doi:10.13026/C28G6P, ODC-By 1.0",
  "files": 327,
  "training": 60,
  "trainingTrials": 2692,
  "held": 43,
  "trials": 1918,
  "models": {
    "post": {
      "mean": 0.5900121548321798,
      "interval": [
        0.5583528084457424,
        0.6219085657887857
      ],
      "confusion": [
        [
          597,
          374
        ],
        [
          410,
          537
        ]
      ]
    },
    "pre": {
      "mean": 0.5377271493403434,
      "interval": [
        0.5162887296774579,
        0.5597292782781396
      ],
      "confusion": [
        [
          570,
          401
        ],
        [
          482,
          465
        ]
      ]
    },
    "pca_post": {
      "mean": 0.5374432958799459,
      "interval": [
        0.5148592311614415,
        0.5617000975412297
      ],
      "confusion": [
        [
          640,
          331
        ],
        [
          550,
          397
        ]
      ]
    },
    "pca_pre": {
      "mean": 0.5186811673208478,
      "interval": [
        0.49956436649325553,
        0.5372355804256334
      ],
      "confusion": [
        [
          561,
          410
        ],
        [
          508,
          439
        ]
      ]
    }
  },
  "variance": {
    "post": [
      {
        "fraction": 0.2913009928105931,
        "projectorMaxError": 7.216449660063518e-16
      },
      {
        "fraction": 0.3191014190729803,
        "projectorMaxError": 7.91033905045424e-16
      },
      {
        "fraction": 0.3792520806959835,
        "projectorMaxError": 1.1102230246251565e-15
      }
    ],
    "pre": [
      {
        "fraction": 0.30262250039190025,
        "projectorMaxError": 6.439293542825908e-15
      },
      {
        "fraction": 0.3139494991465214,
        "projectorMaxError": 4.128641872824801e-16
      },
      {
        "fraction": 0.36748906287870753,
        "projectorMaxError": 1.2490009027033011e-15
      }
    ]
  },
  "contrasts": {
    "post": {
      "mean": -0.05256885895223398,
      "interval": [
        -0.08862864926414299,
        -0.014261286100281503
      ],
      "improved": 14,
      "declined": 29,
      "cells": [
        [
          460,
          180,
          137,
          194
        ],
        [
          307,
          90,
          230,
          320
        ]
      ]
    },
    "pre": {
      "mean": -0.019045982019495627,
      "interval": [
        -0.045603680025161714,
        0.006209198547755458
      ],
      "improved": 18,
      "declined": 25,
      "cells": [
        [
          394,
          167,
          176,
          234
        ],
        [
          289,
          150,
          176,
          332
        ]
      ]
    },
    "spatialTiming": {
      "mean": 0.052285005491836345,
      "interval": [
        0.017092856537780105,
        0.08942823453177477
      ],
      "improved": 27,
      "declined": 16,
      "cells": [
        [
          383,
          214,
          187,
          187
        ],
        [
          313,
          224,
          152,
          258
        ]
      ]
    },
    "pcaTiming": {
      "mean": 0.018762128559098017,
      "interval": [
        -0.004336838950121822,
        0.0422180761670225
      ],
      "improved": 26,
      "declined": 16,
      "cells": [
        [
          398,
          242,
          163,
          168
        ],
        [
          215,
          182,
          224,
          326
        ]
      ]
    }
  }
}
;
