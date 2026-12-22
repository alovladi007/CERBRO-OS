// Within-stage paired recall, linear classifiers only. Aggregate results.
export const evidence = {
  "schema": "cerbro-linear-stages-v1",
  "plan": "5ec8cf48d4a5c0cc3c33abd0f62033f484d0ec0a",
  "sourcePlan": "6e7c2a53bf95fabc8c7da67ff9d9a997cce20ab7",
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "doi": "10.13026/C2X676",
  "license": "ODC-By 1.0",
  "bootstrap": {
    "seed": 818,
    "draws": 10000,
    "unit": "participant"
  },
  "scopes": {
    "full": [
      {
        "people": 78,
        "epochs": 279547,
        "corrected": 4848,
        "lost": 3536,
        "pooled": {
          "value": 0.004693307386593312,
          "bootstrap95": [
            -0.0014103299426115469,
            0.010896504481235324
          ]
        },
        "equalPerson": {
          "value": 0.004199436019825282,
          "bootstrap95": [
            -0.0021290688911231085,
            0.01043563197022467
          ]
        }
      },
      {
        "people": 78,
        "epochs": 21479,
        "corrected": 2497,
        "lost": 1472,
        "pooled": {
          "value": 0.04772102984310256,
          "bootstrap95": [
            0.01626583567747653,
            0.08030195008640914
          ]
        },
        "equalPerson": {
          "value": 0.0398784193355667,
          "bootstrap95": [
            0.010909450211364745,
            0.06896063651006383
          ]
        }
      },
      {
        "people": 78,
        "epochs": 69110,
        "corrected": 6755,
        "lost": 2118,
        "pooled": {
          "value": 0.06709593401823181,
          "bootstrap95": [
            0.04800492518869315,
            0.0871468838298834
          ]
        },
        "equalPerson": {
          "value": 0.06756070956317355,
          "bootstrap95": [
            0.047762698142835944,
            0.08818942742757406
          ]
        }
      },
      {
        "people": 72,
        "epochs": 13033,
        "corrected": 165,
        "lost": 211,
        "pooled": {
          "value": -0.0035295020333000835,
          "bootstrap95": [
            -0.013212356359539117,
            0.00569390134174032
          ]
        },
        "equalPerson": {
          "value": -0.004538325841114859,
          "bootstrap95": [
            -0.014216443095121503,
            0.004690433977308891
          ]
        }
      },
      {
        "people": 78,
        "epochs": 25747,
        "corrected": 3487,
        "lost": 1840,
        "pooled": {
          "value": 0.06396861770303336,
          "bootstrap95": [
            0.025620653031284562,
            0.10037277575729626
          ]
        },
        "equalPerson": {
          "value": 0.06358181591760012,
          "bootstrap95": [
            0.02683776303341143,
            0.10007778571915882
          ]
        }
      }
    ],
    "sleepContext": [
      {
        "people": 78,
        "epochs": 65005,
        "corrected": 1798,
        "lost": 1947,
        "pooled": {
          "value": -0.0022921313745096553,
          "bootstrap95": [
            -0.016872812620443822,
            0.012892289620962076
          ]
        },
        "equalPerson": {
          "value": -0.010189727433610157,
          "bootstrap95": [
            -0.024319652948880853,
            0.0050711303688861994
          ]
        }
      }
    ],
    "outside": [
      {
        "people": 78,
        "epochs": 214542,
        "corrected": 3050,
        "lost": 1589,
        "pooled": {
          "value": 0.00680985541292614,
          "bootstrap95": [
            0.0012774045763345944,
            0.013145678446020692
          ]
        },
        "equalPerson": {
          "value": 0.007361838939865499,
          "bootstrap95": [
            0.001647824066554631,
            0.013826736337339041
          ]
        }
      }
    ]
  }
};
