// Independently reproduced by scripts/replay_imagery.mjs and scripts/imagery_overlap.py.
export const measured = {
  "schema": "cerbro-imagery-pairs-v1",
  "protocol": "9aabb1f5ab3c676ce73a0f6f459f330a7ced7f14",
  "indexSha256": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
  "files": 327,
  "participants": 43,
  "attribution": "Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet",
  "doi": "10.13026/C28G6P",
  "license": "ODC-By-1.0",
  "sides": [
    "left",
    "right"
  ],
  "contrasts": {
    "timing": [
      "pre",
      "post"
    ],
    "order": [
      "sequence",
      "post"
    ],
    "personalization": [
      "frozen",
      "personal"
    ]
  },
  "scope": {
    "timing": [
      4,
      8,
      12
    ],
    "order": [
      4,
      8,
      12
    ],
    "personalization": [
      12
    ]
  },
  "pairs": {
    "timing": [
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
    "order": [
      {
        "bothCorrect": 399,
        "corrected": 156,
        "lost": 288,
        "bothWrong": 128
      },
      {
        "bothCorrect": 426,
        "corrected": 120,
        "lost": 312,
        "bothWrong": 89
      }
    ],
    "personalization": [
      {
        "bothCorrect": 138,
        "corrected": 76,
        "lost": 40,
        "bothWrong": 68
      },
      {
        "bothCorrect": 114,
        "corrected": 53,
        "lost": 68,
        "bothWrong": 84
      }
    ]
  },
  "transitions": {
    "repeat": {
      "total": 425,
      "pre": 187,
      "post": 235
    },
    "switch": {
      "total": 1366,
      "pre": 773,
      "post": 786
    }
  }
};
