// Aggregate-only release. The sequence control is essential to interpretation.
export const evidence = {
  "attribution": "Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet",
  "audit": {
    "amplitude": 99,
    "bytes": 833940288,
    "cues": 4768,
    "excluded": 6,
    "excludedTrials": 56,
    "invalidRuns": 9,
    "timing": 3
  },
  "differences": {
    "order": {
      "bootstrap95": [
        -0.205905011695536,
        -0.138713502403782
      ],
      "change": -0.17333365596203407
    },
    "personalization": {
      "bootstrap95": [
        -0.006092538759689924,
        0.07537375415282392
      ],
      "change": 0.03488372093023257
    },
    "timing": {
      "bootstrap95": [
        -0.0004115336501362366,
        0.06687630332949429
      ],
      "change": 0.03268247964688218
    }
  },
  "doi": "10.13026/C28G6P",
  "files": 327,
  "indexSha256": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
  "license": "ODC-By-1.0",
  "licenseUrl": "https://physionet.org/content/eegmmidb/view-license/1.0.0/",
  "limitations": "Cue direction and imagery coincide. Single cohort. No clinical or device validation.",
  "models": {
    "frozen": {
      "above": 23,
      "balancedAccuracy": 0.5542635658914729,
      "below": 14,
      "bootstrap95": [
        0.5154346622369878,
        0.5960029069767441
      ],
      "confusion": [
        [
          178,
          144
        ],
        [
          137,
          182
        ]
      ],
      "tied": 6
    },
    "personal": {
      "above": 29,
      "balancedAccuracy": 0.5891472868217054,
      "below": 11,
      "bootstrap95": [
        0.5449889258028793,
        0.6351052048726467
      ],
      "confusion": [
        [
          214,
          108
        ],
        [
          152,
          167
        ]
      ],
      "tied": 3
    },
    "post": {
      "above": 30,
      "balancedAccuracy": 0.5705515485181596,
      "below": 10,
      "bootstrap95": [
        0.5403384820281686,
        0.6031373236591748
      ],
      "confusion": [
        [
          555,
          416
        ],
        [
          401,
          546
        ]
      ],
      "tied": 3
    },
    "pre": {
      "above": 28,
      "balancedAccuracy": 0.5378690688712773,
      "below": 8,
      "bootstrap95": [
        0.5189168922772277,
        0.5579172158265873
      ],
      "confusion": [
        [
          562,
          409
        ],
        [
          470,
          477
        ]
      ],
      "tied": 7
    },
    "sequence": {
      "above": 43,
      "balancedAccuracy": 0.7438852044801937,
      "below": 0,
      "bootstrap95": [
        0.7291016425468257,
        0.7583395500255535
      ],
      "confusion": [
        [
          687,
          284
        ],
        [
          209,
          738
        ]
      ],
      "tied": 0
    }
  },
  "power": {
    "post": [
      [
        0.05776475382894211,
        0.03418701482506848,
        0.1038697358849129
      ],
      [
        -0.0832542174657674,
        -0.037869981122980685,
        -0.029682005774915306
      ]
    ],
    "pre": [
      [
        0.03897060776468221,
        0.045664128561866725,
        0.08622148651748195
      ],
      [
        -0.030159225540614863,
        0.006157243716961854,
        0.037181166032632655
      ]
    ]
  },
  "protocol": "9aabb1f5ab3c676ce73a0f6f459f330a7ced7f14",
  "schema": "cerbro-motor-imagery-v1",
  "scriptSha256": "7aab0cf9ae93c39d6d1b7c7469d99006f54fc83d9d039889f4b8e7ea68a22ea9",
  "signFlipP": 3e-05,
  "test": 43,
  "testTrials": 1918,
  "train": 60,
  "trainTrials": 2692,
  "versions": {
    "mne": "1.10.2",
    "numpy": "2.3.5",
    "scipy": "1.17.0"
  }
};
