// Aggregate from the amended routing run. Schalk G (2009), PhysioNet EEGMMIDB 1.0.0, ODC-By.
export const nativeReport=String.raw`{
  "bootstrap": {
    "draws": 10000,
    "seed": 87021,
    "unit": "person"
  },
  "decisionsChecked": 30520,
  "donor": "07",
  "files": {
    "docs/EEG-ROUTING-NATIVE-PLAN.md": "a69885f8b1bb3caa597e38e9efacfa40935a5eaa5477d6dda2c2bc60054097aa",
    "docs/EEG-ROUTING-REPEAT-PLAN.md": "b62de4c9675de7a0368a78e8792dbd3d0fadfa5f73c6c4d123a8d8993067737c",
    "scripts/eeg_reliability.py": "e3e89fe3118830175249e9ce4828dfe51524df4a6251ade1b6b81d5357bfc5aa",
    "scripts/motor_release.py": "d1116482f20c40766b62a08b9cf1031fe8f1b228254878fd36b6bccc8774acf7",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "scripts/routing_native.py": "6fb30049aea2d0ee342e14cbc4161fda54a97ab4771a433789f23eb6ab976988",
    "scripts/routing_repeat.mjs": "716e5743d87380133b1b36ecceec278fa073e52851d41245ae775547cadca84d",
    "scripts/routing_repeat.py": "ac5ae549f6aaf7dd926918b64a3817e61f048ddfcd1185b1e5680689487db6f2",
    "web/lib/eeg-routing.mjs": "36fffd29fc5f364e8b4fe4ac57c7e76cab43eb6d376a216a45f81e980fffdcc9",
    "web/lib/routing-repeat.mjs": "038e2378d843ddfb8885e7cbab928451b6428f13e806b0bc264cddb8a4fb8bde"
  },
  "frames": 1526,
  "gates": {
    "cleanControls": true,
    "noMoreWrongChannels": true,
    "primaryLowerPositive": true,
    "repeatPositive": true
  },
  "indexSha256": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
  "numpy": "2.3.5",
  "passed": true,
  "people": 109,
  "peopleByRate": {
    "128": 3,
    "160": 106
  },
  "previousOutcome": "stopped-native-rate-mismatch",
  "previousProtocol": "9f8b0e5be6de1c91abcbebce7e0f8571f68ba5ce",
  "primary": "08/fault/swap",
  "protocol": "81d5d6d3aaf3c977aa11aa40d8ca6a4be3af14ee",
  "recordings": 327,
  "results": {
    "03": {
      "differentRun": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 109,
          "ineligibleClaims": 0,
          "unresolvedChannels": 1090
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 109,
            "changePP": 0.0,
            "interval95": [
              0.0,
              0.0
            ],
            "neither": 0,
            "relativeOnly": 0
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 109,
          "ineligibleClaims": 0,
          "unresolvedChannels": 1090
        }
      },
      "duplicate": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 2,
          "anyIneligible": 2,
          "erroneousChannels": 2,
          "fullyCorrect": 51,
          "ineligibleClaims": 2,
          "unaffectedComplete": 52,
          "unaffectedCorrect": 668,
          "unresolvedChannels": 420
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 51,
            "changePP": 52.293577981651374,
            "interval95": [
              43.11926605504588,
              61.46788990825688
            ],
            "neither": 1,
            "relativeOnly": 57
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 108,
          "ineligibleClaims": 0,
          "unaffectedComplete": 108,
          "unaffectedCorrect": 871,
          "unresolvedChannels": 219
        }
      },
      "fault": {
        "absolute": {
          "anyAbstention": 59,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 91,
          "erroneousChannels": 0,
          "fullyCorrect": 50,
          "ineligibleClaims": 0,
          "swap": 55,
          "unaffectedComplete": 51,
          "unaffectedCorrect": 577,
          "unresolvedChannels": 293,
          "unresolvedSwap": 54,
          "wrongSwap": 0
        },
        "paired": {
          "delay": {
            "absoluteOnly": 0,
            "both": 91,
            "changePP": 16.51376146788991,
            "interval95": [
              10.091743119266056,
              23.853211009174313
            ],
            "neither": 0,
            "relativeOnly": 18
          },
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 50,
            "changePP": 51.37614678899083,
            "interval95": [
              42.201834862385326,
              60.550458715596335
            ],
            "neither": 3,
            "relativeOnly": 56
          },
          "swap": {
            "absoluteOnly": 0,
            "both": 55,
            "changePP": 46.788990825688074,
            "interval95": [
              37.61467889908257,
              55.96330275229357
            ],
            "neither": 3,
            "relativeOnly": 51
          }
        },
        "relative": {
          "anyAbstention": 3,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 109,
          "erroneousChannels": 0,
          "fullyCorrect": 106,
          "ineligibleClaims": 0,
          "swap": 106,
          "unaffectedComplete": 106,
          "unaffectedCorrect": 760,
          "unresolvedChannels": 6,
          "unresolvedSwap": 3,
          "wrongSwap": 0
        }
      },
      "identical": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 64,
          "ineligibleClaims": 0,
          "unaffectedComplete": 64,
          "unaffectedCorrect": 720,
          "unresolvedChannels": 370
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 64,
            "changePP": 41.284403669724774,
            "interval95": [
              32.11009174311927,
              50.45871559633027
            ],
            "neither": 0,
            "relativeOnly": 45
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 109,
          "ineligibleClaims": 0,
          "unaffectedComplete": 109,
          "unaffectedCorrect": 872,
          "unresolvedChannels": 218
        }
      },
      "noisy": {
        "absolute": {
          "anyAbstention": 73,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 68,
          "erroneousChannels": 0,
          "fullyCorrect": 36,
          "ineligibleClaims": 0,
          "swap": 40,
          "unaffectedComplete": 36,
          "unaffectedCorrect": 419,
          "unresolvedChannels": 511,
          "unresolvedSwap": 69,
          "wrongSwap": 0
        },
        "paired": {
          "delay": {
            "absoluteOnly": 0,
            "both": 68,
            "changePP": 12.844036697247708,
            "interval95": [
              6.422018348623854,
              19.26605504587156
            ],
            "neither": 27,
            "relativeOnly": 14
          },
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 36,
            "changePP": 33.02752293577982,
            "interval95": [
              23.853211009174313,
              42.201834862385326
            ],
            "neither": 37,
            "relativeOnly": 36
          },
          "swap": {
            "absoluteOnly": 0,
            "both": 40,
            "changePP": 32.11009174311927,
            "interval95": [
              23.853211009174313,
              41.284403669724774
            ],
            "neither": 34,
            "relativeOnly": 35
          }
        },
        "relative": {
          "anyAbstention": 37,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 82,
          "erroneousChannels": 0,
          "fullyCorrect": 72,
          "ineligibleClaims": 0,
          "swap": 75,
          "unaffectedComplete": 72,
          "unaffectedCorrect": 564,
          "unresolvedChannels": 290,
          "unresolvedSwap": 34,
          "wrongSwap": 0
        }
      },
      "substitution": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 54,
          "ineligibleClaims": 0,
          "unaffectedComplete": 54,
          "unaffectedCorrect": 739,
          "unresolvedChannels": 351
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 54,
            "changePP": 47.706422018348626,
            "interval95": [
              38.53211009174312,
              56.88073394495413
            ],
            "neither": 3,
            "relativeOnly": 52
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 106,
          "ineligibleClaims": 0,
          "unaffectedComplete": 106,
          "unaffectedCorrect": 974,
          "unresolvedChannels": 116
        }
      },
      "synchronous": {
        "absolute": {
          "anyAbstention": 58,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 51,
          "ineligibleClaims": 0,
          "unaffectedComplete": 51,
          "unaffectedCorrect": 797,
          "unresolvedChannels": 293
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 51,
            "changePP": 50.45871559633027,
            "interval95": [
              41.284403669724774,
              59.63302752293578
            ],
            "neither": 3,
            "relativeOnly": 55
          }
        },
        "relative": {
          "anyAbstention": 3,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 106,
          "ineligibleClaims": 0,
          "unaffectedComplete": 106,
          "unaffectedCorrect": 1084,
          "unresolvedChannels": 6
        }
      }
    },
    "08": {
      "differentRun": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 109,
          "ineligibleClaims": 0,
          "unresolvedChannels": 1090
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 109,
            "changePP": 0.0,
            "interval95": [
              0.0,
              0.0
            ],
            "neither": 0,
            "relativeOnly": 0
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 109,
          "ineligibleClaims": 0,
          "unresolvedChannels": 1090
        }
      },
      "duplicate": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 52,
          "ineligibleClaims": 0,
          "unaffectedComplete": 52,
          "unaffectedCorrect": 674,
          "unresolvedChannels": 416
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 52,
            "changePP": 49.54128440366973,
            "interval95": [
              40.36697247706422,
              58.71559633027523
            ],
            "neither": 3,
            "relativeOnly": 54
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 106,
          "ineligibleClaims": 0,
          "unaffectedComplete": 106,
          "unaffectedCorrect": 868,
          "unresolvedChannels": 222
        }
      },
      "fault": {
        "absolute": {
          "anyAbstention": 58,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 93,
          "erroneousChannels": 0,
          "fullyCorrect": 51,
          "ineligibleClaims": 0,
          "swap": 56,
          "unaffectedComplete": 51,
          "unaffectedCorrect": 581,
          "unresolvedChannels": 280,
          "unresolvedSwap": 53,
          "wrongSwap": 0
        },
        "paired": {
          "delay": {
            "absoluteOnly": 0,
            "both": 93,
            "changePP": 14.678899082568808,
            "interval95": [
              8.256880733944955,
              22.018348623853214
            ],
            "neither": 0,
            "relativeOnly": 16
          },
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 51,
            "changePP": 50.45871559633027,
            "interval95": [
              41.284403669724774,
              59.63302752293578
            ],
            "neither": 3,
            "relativeOnly": 55
          },
          "swap": {
            "absoluteOnly": 0,
            "both": 56,
            "changePP": 45.87155963302752,
            "interval95": [
              36.69724770642202,
              55.04587155963303
            ],
            "neither": 3,
            "relativeOnly": 50
          }
        },
        "relative": {
          "anyAbstention": 3,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 109,
          "erroneousChannels": 0,
          "fullyCorrect": 106,
          "ineligibleClaims": 0,
          "swap": 106,
          "unaffectedComplete": 106,
          "unaffectedCorrect": 759,
          "unresolvedChannels": 7,
          "unresolvedSwap": 3,
          "wrongSwap": 0
        }
      },
      "identical": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 67,
          "ineligibleClaims": 0,
          "unaffectedComplete": 67,
          "unaffectedCorrect": 717,
          "unresolvedChannels": 373
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 67,
            "changePP": 38.53211009174312,
            "interval95": [
              29.357798165137616,
              47.706422018348626
            ],
            "neither": 0,
            "relativeOnly": 42
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 109,
          "ineligibleClaims": 0,
          "unaffectedComplete": 109,
          "unaffectedCorrect": 872,
          "unresolvedChannels": 218
        }
      },
      "noisy": {
        "absolute": {
          "anyAbstention": 80,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 72,
          "erroneousChannels": 0,
          "fullyCorrect": 29,
          "ineligibleClaims": 0,
          "swap": 35,
          "unaffectedComplete": 29,
          "unaffectedCorrect": 414,
          "unresolvedChannels": 510,
          "unresolvedSwap": 74,
          "wrongSwap": 0
        },
        "paired": {
          "delay": {
            "absoluteOnly": 0,
            "both": 72,
            "changePP": 11.009174311926607,
            "interval95": [
              5.5045871559633035,
              17.431192660550458
            ],
            "neither": 25,
            "relativeOnly": 12
          },
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 29,
            "changePP": 35.77981651376147,
            "interval95": [
              26.605504587155966,
              44.95412844036697
            ],
            "neither": 41,
            "relativeOnly": 39
          },
          "swap": {
            "absoluteOnly": 0,
            "both": 35,
            "changePP": 31.19266055045872,
            "interval95": [
              22.018348623853214,
              40.36697247706422
            ],
            "neither": 40,
            "relativeOnly": 34
          }
        },
        "relative": {
          "anyAbstention": 41,
          "anyError": 0,
          "anyIneligible": 0,
          "delay": 84,
          "erroneousChannels": 0,
          "fullyCorrect": 68,
          "ineligibleClaims": 0,
          "swap": 69,
          "unaffectedComplete": 71,
          "unaffectedCorrect": 556,
          "unresolvedChannels": 303,
          "unresolvedSwap": 40,
          "wrongSwap": 0
        }
      },
      "substitution": {
        "absolute": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 50,
          "ineligibleClaims": 0,
          "unaffectedComplete": 50,
          "unaffectedCorrect": 740,
          "unresolvedChannels": 350
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 50,
            "changePP": 51.37614678899083,
            "interval95": [
              42.201834862385326,
              60.550458715596335
            ],
            "neither": 3,
            "relativeOnly": 56
          }
        },
        "relative": {
          "anyAbstention": 109,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 106,
          "ineligibleClaims": 0,
          "unaffectedComplete": 106,
          "unaffectedCorrect": 976,
          "unresolvedChannels": 114
        }
      },
      "synchronous": {
        "absolute": {
          "anyAbstention": 58,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 51,
          "ineligibleClaims": 0,
          "unaffectedComplete": 51,
          "unaffectedCorrect": 808,
          "unresolvedChannels": 282
        },
        "paired": {
          "fullyCorrect": {
            "absoluteOnly": 0,
            "both": 51,
            "changePP": 50.45871559633027,
            "interval95": [
              41.284403669724774,
              59.63302752293578
            ],
            "neither": 3,
            "relativeOnly": 55
          }
        },
        "relative": {
          "anyAbstention": 3,
          "anyError": 0,
          "anyIneligible": 0,
          "erroneousChannels": 0,
          "fullyCorrect": 106,
          "ineligibleClaims": 0,
          "unaffectedComplete": 106,
          "unaffectedCorrect": 1084,
          "unresolvedChannels": 6
        }
      }
    }
  },
  "schema": "cerebro-routing-native-v1",
  "zeroUpper95": 0.027109539554339923
}
`;
