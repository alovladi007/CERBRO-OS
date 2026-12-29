export const corkContinuity = {
  "coverage": {
    "all": {
      "hours": 169,
      "minutes": 10075,
      "people": 53
    },
    "availableSeconds": 607224,
    "derivations": 6,
    "eligible": {
      "hours": 169,
      "minutes": 10075,
      "people": 53
    },
    "eligibleBipolarSeconds": 3627000,
    "explicitTiming": 0,
    "inputMeasurements": 1091174400,
    "quality": {
      "flatInput": 1139,
      "flatLead": 1101,
      "invalidMinutes": 65,
      "minutes": 10075,
      "rail": 37,
      "rejected": 1176,
      "ties": 0
    },
    "rates": {
      "200": {
        "hours": 96,
        "minutes": 5738,
        "people": 29
      },
      "256": {
        "hours": 73,
        "minutes": 4337,
        "people": 24
      }
    },
    "seconds": 608400,
    "selectedInputs": 8,
    "usableBipolarSeconds": 3627000
  },
  "descriptor": "10.1038/s41597-023-02002-8",
  "doi": "10.5281/zenodo.7477575",
  "files": {
    "EDF_format.zip": "6e92f7436bbca9a203a8d8c30e207fd210c3ee19a43374688ac49b08e0d8949f",
    "eeg_grades.csv": "6d6517c2239492428fc619a80b07779797a593c71b1a52b23359cfc65246a9fc",
    "metadata.csv": "02ae0defdc60bac356b4865b71330d5e584b428dcbe877add8825bb8a8695e55"
  },
  "grade4": {
    "observed": {
      "bootstrap95": [
        0.8972222222222219,
        1.882794517681523
      ],
      "undefinedDraws": 50,
      "value": 1.397006695961498
    },
    "status": "reported",
    "support": {
      "hours": 12,
      "minutes": 702,
      "people": 5
    }
  },
  "license": "CC BY 4.0",
  "limits": "Selected hours at one neonatal unit. Consensus grades include several attributes. No time-level labels, clinical inference or independent reference for suppression.",
  "method": {
    "blockSeconds": 60,
    "bootstrapDraws": 10000,
    "bootstrapSeed": 53169,
    "difference": "grades 2\u20133 minus grade 1, equal person weights within group",
    "hz": [
      1,
      30
    ],
    "minDraws": 9500,
    "minMinutes": 45,
    "minPrimary": 10,
    "minSecondary": 5,
    "quietSeconds": 12,
    "randomExpectation": 2.2,
    "shuffleSeed": 71053,
    "windowSeconds": 1
  },
  "primary": {
    "measures": {
      "level": {
        "difference": {
          "bootstrap95": [
            -8.220961987639695,
            -4.090055005650191
          ],
          "undefinedDraws": 0,
          "value": -5.988593411054758
        },
        "grade1": {
          "bootstrap95": [
            12.19044215063715,
            16.060410760522725
          ],
          "undefinedDraws": 0,
          "value": 13.998948337230969
        },
        "grades23": {
          "bootstrap95": [
            6.963207472128175,
            9.139234435641407
          ],
          "undefinedDraws": 0,
          "value": 8.01035492617621
        }
      },
      "observed": {
        "difference": {
          "bootstrap95": [
            0.76797523424536,
            1.4131398842400213
          ],
          "undefinedDraws": 0,
          "value": 1.092706578211128
        },
        "grade1": {
          "bootstrap95": [
            1.8213160752661777,
            2.1349730956999404
          ],
          "undefinedDraws": 0,
          "value": 1.9718372503357355
        },
        "grades23": {
          "bootstrap95": [
            2.763034801517497,
            3.3633130168744905
          ],
          "undefinedDraws": 0,
          "value": 3.0645438285468636
        }
      },
      "observedMinusShuffled": {
        "difference": {
          "bootstrap95": [
            0.7534522295198677,
            1.383392085826765
          ],
          "undefinedDraws": 0,
          "value": 1.0695782448991742
        },
        "grade1": {
          "bootstrap95": [
            1.8389184531167457,
            2.134806484574503
          ],
          "undefinedDraws": 0,
          "value": 1.9824053529176497
        },
        "grades23": {
          "bootstrap95": [
            2.7605671825970077,
            3.3424783753322718
          ],
          "undefinedDraws": 0,
          "value": 3.051983597816824
        }
      },
      "shuffled": {
        "difference": {
          "bootstrap95": [
            -0.020384518314483104,
            0.06700187483339444
          ],
          "undefinedDraws": 0,
          "value": 0.023128333311954102
        },
        "grade1": {
          "bootstrap95": [
            -0.045567008970117916,
            0.023014740925045376
          ],
          "undefinedDraws": 0,
          "value": -0.010568102581914698
        },
        "grades23": {
          "bootstrap95": [
            -0.02181118994018389,
            0.04713753734008684
          ],
          "undefinedDraws": 0,
          "value": 0.012560230730039403
        }
      }
    },
    "status": "reported",
    "support": {
      "both": 16,
      "either": 52,
      "grade1": {
        "hours": 104,
        "minutes": 6203,
        "people": 41
      },
      "grades23": {
        "hours": 53,
        "minutes": 3170,
        "people": 27
      }
    }
  },
  "protocol": "ceee196c4114fc428c4ba659b040aa814b557955",
  "schema": "cerebro-cork-continuity-v1",
  "sensitivity": {
    "complete": {
      "measures": {
        "observed": {
          "difference": {
            "bootstrap95": [
              0.7890467481601118,
              1.468957561728395
            ],
            "undefinedDraws": 0,
            "value": 1.1302867798353913
          },
          "grade1": {
            "bootstrap95": [
              1.7433624738236015,
              2.1132461240310074
            ],
            "undefinedDraws": 0,
            "value": 1.923159722222222
          },
          "grades23": {
            "bootstrap95": [
              2.7504403409090905,
              3.353646695997239
            ],
            "undefinedDraws": 0,
            "value": 3.0534465020576134
          }
        }
      },
      "status": "reported",
      "support": {
        "both": 16,
        "either": 51,
        "grade1": {
          "hours": 87,
          "minutes": 5220,
          "people": 40
        },
        "grades23": {
          "hours": 50,
          "minutes": 3000,
          "people": 27
        }
      }
    },
    "first": {
      "measures": {
        "observed": {
          "difference": {
            "bootstrap95": [
              0.6952153562493357,
              1.6979176663448805
            ],
            "undefinedDraws": 0,
            "value": 1.2063755304314754
          },
          "grade1": {
            "bootstrap95": [
              1.794361169962335,
              2.1955226922585673
            ],
            "undefinedDraws": 0,
            "value": 1.9899486742942487
          },
          "grades23": {
            "bootstrap95": [
              2.7270793269230764,
              3.6367426943308008
            ],
            "undefinedDraws": 0,
            "value": 3.196324204725724
          }
        }
      },
      "status": "reported",
      "support": {
        "both": 0,
        "either": 50,
        "grade1": {
          "hours": 36,
          "minutes": 2138,
          "people": 36
        },
        "grades23": {
          "hours": 14,
          "minutes": 837,
          "people": 14
        }
      }
    },
    "hz200": {
      "measures": {
        "observed": {
          "difference": {
            "bootstrap95": [
              0.756911805127463,
              1.5076751999549654
            ],
            "undefinedDraws": 0,
            "value": 1.137463786617354
          },
          "grade1": {
            "bootstrap95": [
              1.7637272775978388,
              2.20807802536406
            ],
            "undefinedDraws": 0,
            "value": 1.9743038425937776
          },
          "grades23": {
            "bootstrap95": [
              2.7902641579230565,
              3.4205909149062474
            ],
            "undefinedDraws": 0,
            "value": 3.1117676292111316
          }
        }
      },
      "status": "reported",
      "support": {
        "both": 12,
        "either": 28,
        "grade1": {
          "hours": 54,
          "minutes": 3220,
          "people": 22
        },
        "grades23": {
          "hours": 33,
          "minutes": 1979,
          "people": 18
        }
      }
    },
    "hz256": {
      "measures": {
        "observed": {
          "difference": {
            "bootstrap95": [
              0.36254533950140305,
              1.7002183478301058
            ],
            "undefinedDraws": 0,
            "value": 1.0011150310761139
          },
          "grade1": {
            "bootstrap95": [
              1.754319110676761,
              2.199388223617412
            ],
            "undefinedDraws": 0,
            "value": 1.9689811961422128
          },
          "grades23": {
            "bootstrap95": [
              2.3378825995807127,
              3.6561518491839724
            ],
            "undefinedDraws": 0,
            "value": 2.9700962272183267
          }
        }
      },
      "status": "reported",
      "support": {
        "both": 4,
        "either": 24,
        "grade1": {
          "hours": 50,
          "minutes": 2983,
          "people": 19
        },
        "grades23": {
          "hours": 20,
          "minutes": 1191,
          "people": 9
        }
      }
    },
    "paired": {
      "measures": {
        "observed": {
          "difference": {
            "bootstrap95": [
              0.6432449274374734,
              1.3859922201770947
            ],
            "undefinedDraws": 0,
            "value": 1.0293423365025411
          },
          "grade1": {
            "bootstrap95": [
              1.7814367635774866,
              2.367627275122318
            ],
            "undefinedDraws": 0,
            "value": 2.04917402413776
          },
          "grades23": {
            "bootstrap95": [
              2.754238310708899,
              3.364155994978029
            ],
            "undefinedDraws": 0,
            "value": 3.078516360640301
          }
        }
      },
      "status": "reported",
      "support": {
        "both": 16,
        "either": 16,
        "grade1": {
          "hours": 37,
          "minutes": 2212,
          "people": 16
        },
        "grades23": {
          "hours": 28,
          "minutes": 1679,
          "people": 16
        }
      }
    }
  },
  "source": "John M. O\u2019Toole, Sean R. Mathieson, Fabio Magarelli, William P. Marnane, Gordon Lightbody and Geraldine B. Boylan. Neonatal EEG Graded for Severity of Background Abnormalities. Zenodo.",
  "version": "2.0"
};
