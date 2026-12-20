// Aggregate estimates only. Compare with scripts/graz_b.py via matchesReport.
export const calibration = {
  "schema": "cerbro-graz-b-summary-v1",
  "protocol": "c8413b66a72a07ecb5fefeb396aa6a8eef1b34d8",
  "dataset": "BNCI 004-2014",
  "attribution": "Leeb et al., Graz University of Technology, BCI Competition IV dataset 2b",
  "source": "https://bnci-horizon-2020.eu/database/data-sets",
  "license": "CC BY-ND 4.0 (source data)",
  "licenseUrl": "https://creativecommons.org/licenses/by-nd/4.0/",
  "limitations": "Exploratory, nine participants. Feedback, training size and session order are confounded.",
  "files": 18,
  "participants": 9,
  "sessions": 45,
  "bytes": 477981271,
  "fits": 432,
  "draws": 20000,
  "manifestSha256": "fb407aa8c26ab12f0d8609c3dba8fb646b294146d775ed1b42368559d09d6b90",
  "screening": [
    {
      "samples": 16878459,
      "trials": 1120,
      "flagged": 204,
      "incomplete": 0,
      "nonfinite": 0,
      "retained": 916
    },
    {
      "samples": 16721406,
      "trials": 1120,
      "flagged": 192,
      "incomplete": 0,
      "nonfinite": 0,
      "retained": 928
    },
    {
      "samples": 12602877,
      "trials": 1440,
      "flagged": 258,
      "incomplete": 0,
      "nonfinite": 0,
      "retained": 1182
    },
    {
      "samples": 12177873,
      "trials": 1400,
      "flagged": 275,
      "incomplete": 0,
      "nonfinite": 0,
      "retained": 1125
    },
    {
      "samples": 12562065,
      "trials": 1440,
      "flagged": 324,
      "incomplete": 0,
      "nonfinite": 0,
      "retained": 1116
    }
  ],
  "training": {
    "screen": 1844,
    "add20": 2024,
    "add40": 2204,
    "add80": 2564,
    "all": 3026,
    "feedback": 1182
  },
  "totals": {
    "samples": 70942680,
    "trials": 6520,
    "flagged": 1253,
    "incomplete": 0,
    "nonfinite": 0,
    "retained": 5267
  },
  "primary": {
    "score": 0.7188603801261821,
    "ci": [
      0.6241704258825399,
      0.8142502903698704
    ],
    "change": 0.020368042026669933,
    "paired95": [
      -0.0007872423425171053,
      0.04672736132681347
    ],
    "omitOne": [
      0.009430922094157702,
      0.02648933060434258
    ],
    "improved": 7,
    "declined": 2,
    "cells": [
      [
        749,
        102,
        42,
        225
      ],
      [
        705,
        68,
        84,
        266
      ]
    ]
  },
  "plans": [
    "screen",
    "add20",
    "add40",
    "add80",
    "all",
    "feedback"
  ],
  "metrics": "Scores in percent to two decimals, ordered by plans. Paired 95% intervals in proportions compare training on sessions 1–3 to screening alone. Null means the secondary pre-cue score is omitted from this summary.",
  "scores": {
    "post": {
      "full": [
        69.85,
        71.22,
        71.11,
        71.97,
        71.89,
        71.7
      ],
      "four": [
        69.13,
        70.85,
        71.47,
        71.18,
        71.38,
        71.71
      ],
      "five": [
        70.73,
        71.7,
        70.87,
        72.89,
        72.54,
        71.75
      ],
      "low": [
        62.13,
        62.59,
        62.82,
        64.29,
        64.06,
        64.09
      ],
      "middle": [
        60.72,
        61.43,
        61.62,
        61.06,
        60.32,
        60.48
      ],
      "high": [
        61.44,
        62.98,
        63.74,
        66.58,
        66.48,
        65.25
      ]
    },
    "pre": {
      "full": [
        48.58,
        48.86,
        49.96,
        49.98,
        49.21,
        49.3
      ],
      "four": [
        49.27,
        null,
        null,
        null,
        49.99,
        null
      ],
      "five": [
        47.78,
        null,
        null,
        null,
        48.6,
        null
      ],
      "low": [
        48.41,
        null,
        null,
        null,
        49.66,
        null
      ],
      "middle": [
        48.1,
        null,
        null,
        null,
        48.12,
        null
      ],
      "high": [
        50.29,
        null,
        null,
        null,
        50.46,
        null
      ]
    }
  },
  "intervals": {
    "post": {
      "full": [
        -0.00079,
        0.04673
      ],
      "four": [
        -0.0143,
        0.06315
      ],
      "five": [
        0.00222,
        0.03548
      ],
      "low": [
        0.00064,
        0.04237
      ],
      "middle": [
        -0.01856,
        0.00975
      ],
      "high": [
        0.0163,
        0.10828
      ]
    },
    "pre": {
      "full": [
        -0.00718,
        0.01849
      ],
      "four": [
        -0.01443,
        0.02752
      ],
      "five": [
        -0.00748,
        0.02495
      ],
      "low": [
        -0.00969,
        0.03871
      ],
      "middle": [
        -0.01547,
        0.0138
      ],
      "high": [
        -0.01583,
        0.01968
      ]
    }
  }
};
