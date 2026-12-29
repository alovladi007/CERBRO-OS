// Generated from docs/STATE-DONORS-RESULTS.json for the offline shell, preserving the terminal newline.
export const donorReportText = `{
  "attribution": "Wirsich et al., Zenodo v1, CC BY 4.0. New matched-budget donor comparisons.",
  "checks": {
    "earlierMse": {
      "release": {
        "combined": 0.027810686868364607,
        "history": 0.033172051712285,
        "peers": 0.034196300044547316,
        "recent": 0.0401901366965461
      },
      "reverse": {
        "combined": 0.0283256630862474,
        "history": 0.03493392340631794,
        "peers": 0.03249257750424613,
        "recent": 0.042539298955256696
      }
    },
    "inclusionScenarios": 5,
    "maxErrors": {
      "inclusionContrasts": 3.0531133177191805e-16,
      "inclusionMeanPrediction": 6.938893903907228e-18,
      "inclusionMse": 1.3877787807814457e-17,
      "inclusionSampling": 1.1275702593849246e-17,
      "priorTerms": 6.938893903907228e-18,
      "publishedMse": 0.0
    }
  },
  "coverage": {
    "atlas": "desikan",
    "calibrationSessions": 49,
    "edges": 2278,
    "externalPeople": 46,
    "groups": {
      "256Ch3T": 21,
      "64Ch1_5T": 16,
      "64Ch3T": 26,
      "64Ch7T": 9
    },
    "modality": "fmri",
    "onePriorScan": 3,
    "people": 72,
    "repeatedSessions": 75,
    "sessions": 121,
    "targetGroup": "64Ch3T",
    "targets": 26,
    "twoPriorScans": 23
  },
  "doi": "10.5281/zenodo.3905103",
  "files": {
    "eeg-fmri_connectomes_desikan.zip": {
      "bytes": 33881215,
      "md5": "def75312aec82a0520b255889235d413",
      "sha256": "b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346"
    }
  },
  "jackknife": {
    "byGroup": {
      "256Ch3T": 21,
      "64Ch1_5T": 16,
      "64Ch3T": 26,
      "64Ch7T": 9
    },
    "deletions": 72,
    "favoredReference": "uncertain",
    "normalMultiplier": 1.959963984540054,
    "statistics": {
      "absoluteDifference": {
        "conditional95": [
          -6.363479815940003e-05,
          0.0015712153827380161
        ],
        "degenerate": false,
        "se": 0.0004170612811747833
      },
      "externalGain": {
        "conditional95": [
          0.09328153320049776,
          0.17441397612123105
        ],
        "degenerate": false,
        "se": 0.020697432085664748
      },
      "localGain": {
        "conditional95": [
          0.10676974924706839,
          0.20637307209667488
        ],
        "degenerate": false,
        "se": 0.025409477836140053
      },
      "penalty": {
        "conditional95": [
          -0.0005177948157445399,
          0.04596510683775902
        ],
        "degenerate": false,
        "se": 0.011858100970261382
      }
    }
  },
  "methodSha256": {
    "docs/STATE-DONORS-PLAN.md": "677c389cb519537ee570b40689fa671760f676d379c24e9d705c7a581f3153d7",
    "docs/STATE-REPLAY-PLAN.md": "f029ed62e4134440b53ee4d7154980d4e85ec5675e6f5ec960f109020464a008",
    "scripts/connectome.lock.json": "5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c",
    "scripts/connectome_contrasts.py": "b11d218909e879f01ab1a1403bdee200e560dc80b23bad537483ddb4105302c3",
    "scripts/connectome_fetch.py": "f9a96ef9edd0ce1b12cb780650590bff5505e9ab4dea65a3ff025f257f757f9c",
    "scripts/connectome_sessions.py": "dbfced9b8a73e99f4d04f833876bb482f0cd2f8a3cf47cc88d80ba0039a32b79",
    "scripts/connectome_study.py": "31d747988f20c9ef7bcd3690468986d2f48978f6c56470cb5a953ee0f05f44e9",
    "scripts/contrast_statistics.py": "bb6b6ca2251a80c317ae031f568e86aa64ae4c13f360769ff997fe7506995d6e",
    "scripts/graz_fetch.py": "48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "scripts/state_donors.py": "9c1a9f4e9dfed1ab55f540fac06b2908d3424e32fa6e1f6af33d8a8225d8a857",
    "scripts/state_replay.py": "4e74f1628c988dfad9e263d70e33d836953639a2a8d39bedb949a486922b3ccc"
  },
  "planSha256": "677c389cb519537ee570b40689fa671760f676d379c24e9d705c7a581f3153d7",
  "primary": {
    "estimates": {
      "absoluteDifference": 0.000753790292289308,
      "externalGain": 0.1338477546608644,
      "localGain": 0.15657141067187164,
      "penalty": 0.02272365601100724
    },
    "externalAvailable": {
      "256Ch3T": 21,
      "64Ch1_5T": 16,
      "64Ch7T": 9
    },
    "externalDraws": {
      "256Ch3T": 4,
      "64Ch1_5T": 4,
      "64Ch7T": 4
    },
    "localAvailable": 25,
    "localDraw": 12,
    "mse": {
      "externalCombined": 0.028732047073101574,
      "externalOnly": 0.04115387920878301,
      "history": 0.033172051712285,
      "localCombined": 0.027978256780812265,
      "localOnly": 0.03551593122331358,
      "recent": 0.04019013669654611
    },
    "omitted": null,
    "order": "release",
    "terms": {
      "externalCombined": {
        "meanPrediction": 0.028446230011049792,
        "sampling": 0.00028581706205178147
      },
      "externalOnly": {
        "meanPrediction": 0.038905771897182445,
        "sampling": 0.0022481073116005666
      },
      "localCombined": {
        "meanPrediction": 0.027810686868364607,
        "sampling": 0.00016756991244765834
      },
      "localOnly": {
        "meanPrediction": 0.034196300044547316,
        "sampling": 0.0013196311787662613
      }
    }
  },
  "priorProtocolCommit": "e9dab37f1ea0c6d6ce12cdf2f20e2125de2e8eef",
  "protocolCommit": "9fb137241e43e2561395218cfc3aab05aa356986",
  "publicationDoi": "10.1016/j.neuroimage.2021.117864",
  "schema": "cerbro-state-donors-v1",
  "scope": "One repeated acquisition group. Release order and donor availability are unverified in time.",
  "sensitivity": [
    {
      "estimates": {
        "absoluteDifference": 0.0006555471711482894,
        "externalGain": 0.1653167594116154,
        "localGain": 0.1840821057348322,
        "penalty": 0.018765346323216903
      },
      "externalAvailable": {
        "256Ch3T": 21,
        "64Ch1_5T": 16,
        "64Ch7T": 9
      },
      "externalDraws": {
        "256Ch3T": 4,
        "64Ch1_5T": 4,
        "64Ch7T": 4
      },
      "localAvailable": 25,
      "localDraw": 12,
      "mse": {
        "externalCombined": 0.029158760395251882,
        "externalOnly": 0.039461354577882524,
        "history": 0.03493392340631794,
        "localCombined": 0.028503213224103593,
        "localOnly": 0.03388911282545655,
        "recent": 0.04253929895525669
      },
      "omitted": null,
      "order": "reverse",
      "terms": {
        "externalCombined": {
          "meanPrediction": 0.0288729433332001,
          "sampling": 0.00028581706205178147
        },
        "externalOnly": {
          "meanPrediction": 0.03721324726628196,
          "sampling": 0.0022481073116005666
        },
        "localCombined": {
          "meanPrediction": 0.028325663086247396,
          "sampling": 0.00017755013785619692
        },
        "localOnly": {
          "meanPrediction": 0.03249257750424614,
          "sampling": 0.0013965353212104113
        }
      }
    },
    {
      "estimates": {
        "absoluteDifference": 0.0008083991178110816,
        "externalGain": 0.13220152469609103,
        "localGain": 0.15657141067187164,
        "penalty": 0.024369885975780554
      },
      "externalAvailable": {
        "256Ch3T": 21,
        "64Ch7T": 9
      },
      "externalDraws": {
        "256Ch3T": 6,
        "64Ch7T": 6
      },
      "localAvailable": 25,
      "localDraw": 12,
      "mse": {
        "externalCombined": 0.028786655898623347,
        "externalOnly": 0.04164009077390554,
        "history": 0.033172051712285,
        "localCombined": 0.027978256780812265,
        "localOnly": 0.03551593122331358,
        "recent": 0.04019013669654611
      },
      "omitted": "64Ch1_5T",
      "order": "release",
      "terms": {
        "externalCombined": {
          "meanPrediction": 0.02854346736307569,
          "sampling": 0.0002431885355476566
        },
        "externalOnly": {
          "meanPrediction": 0.03972728010774918,
          "sampling": 0.001912810666156358
        },
        "localCombined": {
          "meanPrediction": 0.027810686868364607,
          "sampling": 0.00016756991244765834
        },
        "localOnly": {
          "meanPrediction": 0.034196300044547316,
          "sampling": 0.0013196311787662613
        }
      }
    },
    {
      "estimates": {
        "absoluteDifference": 0.0006302154333841167,
        "externalGain": 0.1375730249569862,
        "localGain": 0.15657141067187164,
        "penalty": 0.018998385714885446
      },
      "externalAvailable": {
        "256Ch3T": 21,
        "64Ch1_5T": 16
      },
      "externalDraws": {
        "256Ch3T": 6,
        "64Ch1_5T": 6
      },
      "localAvailable": 25,
      "localDraw": 12,
      "mse": {
        "externalCombined": 0.028608472214196382,
        "externalOnly": 0.04000495190901044,
        "history": 0.033172051712285,
        "localCombined": 0.027978256780812265,
        "localOnly": 0.03551593122331358,
        "recent": 0.04019013669654611
      },
      "omitted": "64Ch7T",
      "order": "release",
      "terms": {
        "externalCombined": {
          "meanPrediction": 0.02834859223415829,
          "sampling": 0.0002598799800380926
        },
        "externalOnly": {
          "meanPrediction": 0.03796085391476124,
          "sampling": 0.0020440979942491985
        },
        "localCombined": {
          "meanPrediction": 0.027810686868364607,
          "sampling": 0.00016756991244765834
        },
        "localOnly": {
          "meanPrediction": 0.034196300044547316,
          "sampling": 0.0013196311787662613
        }
      }
    },
    {
      "estimates": {
        "absoluteDifference": 0.0012327193075359795,
        "externalGain": 0.11941002800468337,
        "localGain": 0.15657141067187164,
        "penalty": 0.03716138266718823
      },
      "externalAvailable": {
        "64Ch1_5T": 16,
        "64Ch7T": 9
      },
      "externalDraws": {
        "64Ch1_5T": 6,
        "64Ch7T": 6
      },
      "localAvailable": 25,
      "localDraw": 12,
      "mse": {
        "externalCombined": 0.029210976088348245,
        "externalOnly": 0.04504117772514735,
        "history": 0.033172051712285,
        "localCombined": 0.027978256780812265,
        "localOnly": 0.03551593122331358,
        "recent": 0.04019013669654611
      },
      "omitted": "256Ch3T",
      "order": "release",
      "terms": {
        "externalCombined": {
          "meanPrediction": 0.029040728275317264,
          "sampling": 0.0001702478130309802
        },
        "externalOnly": {
          "meanPrediction": 0.04370208568315577,
          "sampling": 0.0013390920419915754
        },
        "localCombined": {
          "meanPrediction": 0.027810686868364607,
          "sampling": 0.00016756991244765834
        },
        "localOnly": {
          "meanPrediction": 0.034196300044547316,
          "sampling": 0.0013196311787662613
        }
      }
    }
  ],
  "versions": {
    "numpy": "2.3.5",
    "python": "3.12.16",
    "scipy": "1.17.0"
  }
}
`;
