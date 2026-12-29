// Exact public receipt bytes, including the trailing newline. Source credit is in the aggregate.
export const calibrationText=`{
  "assessment": {
    "advantage": false,
    "conditions": {
      "matchedBelowMismatch": true,
      "positiveOverOriginal": true,
      "positiveOverTrainingMean": false
    },
    "primaryDirection": "higher-error"
  },
  "attribution": "Wirsich et al., Zenodo v1. New analysis of local EEG reference calibration for processed EEG and fMRI connectivity estimates.",
  "centers": {
    "256Ch3T": {
      "effects": {
        "calibratedMismatchGain": 0.005435245419047829,
        "calibratedMismatchReduction": 0.000279124881879686,
        "originalGain": 0.20389798018219485,
        "originalReduction": 0.013081473209676286,
        "trainingMeanGain": -0.05253575027802748,
        "trainingMeanReduction": -0.00254935632454191
      },
      "orderedComparisons": 1627920,
      "people": 21,
      "sessions": 21,
      "targetPanels": 101745,
      "terms": {
        "calibrated": 0.05107548017449762,
        "calibratedMismatch": 0.0513546050563773,
        "commonCost": 0.013741629454925257,
        "correctionEnergy": 0.0028284812064215945,
        "covariance": 0.0001329166104188984,
        "original": 0.0641569533841739,
        "originalMismatch": 0.0644360782660536,
        "panelVariance": 0.0004525569930274552,
        "spread": 0.0021550333001307386,
        "trainingMean": 0.04852612384995571,
        "withinCost": 0.0018892000792929417
      }
    },
    "64Ch1_5T": {
      "effects": {
        "calibratedMismatchGain": -0.00013908529518080748,
        "calibratedMismatchReduction": -5.196674553342717e-06,
        "originalGain": 0.029902868600349852,
        "originalReduction": 0.0011518669962641767,
        "trainingMeanGain": -0.03590387413544849,
        "trainingMeanReduction": -0.001295169349862034
      },
      "orderedComparisons": 240240,
      "people": 16,
      "sessions": 16,
      "targetPanels": 21840,
      "terms": {
        "calibrated": 0.03736841718311714,
        "calibratedMismatch": 0.0373632205085638,
        "commonCost": 0.0014746849572509235,
        "correctionEnergy": 0.001289972675308694,
        "covariance": -2.4359411968789904e-06,
        "original": 0.03852028417938132,
        "originalMismatch": 0.03851508750482797,
        "panelVariance": 0.0001891959923786084,
        "spread": 0.0009674795064815206,
        "trainingMean": 0.03607324783325511,
        "withinCost": 0.0009723513888752785
      }
    },
    "64Ch3T": {
      "effects": {
        "calibratedMismatchGain": 0.01729322934775457,
        "calibratedMismatchReduction": 0.0004584301305083395,
        "originalGain": 0.08647816349637683,
        "originalReduction": 0.002466087751479714,
        "trainingMeanGain": -0.11363044494644914,
        "trainingMeanReduction": -0.0026581201826527366
      },
      "orderedComparisons": 6906900,
      "people": 26,
      "sessions": 75,
      "targetPanels": 328900,
      "terms": {
        "calibrated": 0.026050796185157498,
        "calibratedMismatch": 0.026509226315665838,
        "commonCost": 0.0031676597418050308,
        "correctionEnergy": 0.003116550313161076,
        "covariance": 0.000220399101205933,
        "original": 0.028516883936637212,
        "originalMismatch": 0.028975314067145555,
        "panelVariance": 0.0005235804526110607,
        "spread": 0.0023973463947392893,
        "trainingMean": 0.02339267600250476,
        "withinCost": 0.0019565481923274233
      }
    },
    "64Ch7T": {
      "effects": {
        "calibratedMismatchGain": -0.0016092950632620173,
        "calibratedMismatchReduction": -9.274813326178716e-05,
        "originalGain": -0.004669283360598353,
        "originalReduction": -0.00026828410972772054,
        "trainingMeanGain": -0.013934796782514747,
        "trainingMeanReduction": -0.0007933383642868969
      },
      "orderedComparisons": 2520,
      "people": 9,
      "sessions": 9,
      "targetPanels": 630,
      "terms": {
        "calibrated": 0.0577255187662553,
        "calibratedMismatch": 0.05763277063299351,
        "commonCost": -5.558602818028119e-05,
        "correctionEnergy": 0.0007005902310251089,
        "covariance": -4.122139256079537e-05,
        "original": 0.05745723465652758,
        "originalMismatch": 0.057364486523265784,
        "panelVariance": 7.005902310251093e-05,
        "spread": 0.0004981974976178553,
        "trainingMean": 0.0569321804019684,
        "withinCost": 0.000580640282739446
      }
    }
  },
  "checks": {
    "commonShiftChecks": 4,
    "deletionFoldRefits": 288,
    "generated": {
      "enumeratedCases": 6,
      "negativeControls": 4,
      "opposingDirection": true,
      "zeroSpread": true
    },
    "heldTargetAlterations": 4,
    "independentPanelGroups": 4,
    "originalFoldRefits": 4,
    "pairedReaderAgreement": true,
    "pairingDifferenceInvariant": true,
    "verifiedPriorLosses": 15
  },
  "codeLock": "076bda6762f901b17c184b5489485c91248cc6916739a2a95fa221c781151128",
  "codeSha256": {
    "scripts/connectome_calibration.py": "a8bfeb095a26a55796cd503dbe5e41ccb2087c76d697f7a8ef2dbfc20bbfe782",
    "tests/test_connectome_calibration.py": "83f975d66982bb14fbdb6f4b1ef293a4267edcc7a97fcc9d4cdb32f977dfdfdf"
  },
  "coverage": {
    "atlas": "desikan",
    "edges": 2278,
    "eegBands": [
      "delta",
      "theta",
      "alpha",
      "beta",
      "gamma"
    ],
    "eegMethod": "cohi",
    "groups": 4,
    "localEegReferences": 4,
    "orderedComparisons": 8777580,
    "pairedSessionsPerPerson": {
      "1": 46,
      "2": 3,
      "3": 23
    },
    "people": 72,
    "regions": 68,
    "sessions": 121,
    "targetPanels": 453115
  },
  "dependencySha256": {
    "docs/CONNECTOME-PROTOCOL.md": "ddf4f1eb6ccce62e44030cd4852d6160273bd87e01c01eca42c986cf9aa7468e",
    "scripts/connectome.lock.json": "5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c",
    "scripts/connectome_contrasts.py": "b11d218909e879f01ab1a1403bdee200e560dc80b23bad537483ddb4105302c3",
    "scripts/connectome_fetch.py": "f9a96ef9edd0ce1b12cb780650590bff5505e9ab4dea65a3ff025f257f757f9c",
    "scripts/connectome_sessions.py": "dbfced9b8a73e99f4d04f833876bb482f0cd2f8a3cf47cc88d80ba0039a32b79",
    "scripts/connectome_study.py": "31d747988f20c9ef7bcd3690468986d2f48978f6c56470cb5a953ee0f05f44e9",
    "scripts/contrast_statistics.py": "bb6b6ca2251a80c317ae031f568e86aa64ae4c13f360769ff997fe7506995d6e",
    "scripts/graz_fetch.py": "48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "web/lib/connectome-evidence.mjs": "2d22157ebd99ebcbb1da90e31b112f97929d7e2b56fddb5778b28b631be6466c"
  },
  "design": {
    "control": "Distinct substituted EEG outside the same panel",
    "critical": 1.959963984540054,
    "deletions": 72,
    "gain": "One minus calibrated MSE divided by comparator MSE after pooling losses",
    "interval": "Conditional 95% stratified delete-one-person jackknife",
    "penalty": 1.0,
    "primary": "equalCenter.effects.trainingMeanGain",
    "reduction": "Comparator minus calibrated MSE. Positive favors calibration.",
    "secondary": "equalCenter.effects.originalGain",
    "sensitivity": "Equal people",
    "standardDeviationFloor": 1e-10
  },
  "doi": "10.5281/zenodo.3905103",
  "equalCenter": {
    "effects": {
      "calibratedMismatchGain": 0.0037001669634512124,
      "calibratedMismatchReduction": 0.00015990255114321783,
      "originalGain": 0.0870979365451392,
      "originalReduction": 0.004107785961923113,
      "trainingMeanGain": -0.04423840151287295,
      "trainingMeanReduction": -0.001823996055335897
    },
    "terms": {
      "calibrated": 0.04305505307725689,
      "calibratedMismatch": 0.04321495562840011,
      "commonCost": 0.004582097031450232,
      "correctionEnergy": 0.0019838986064791182,
      "covariance": 7.741459446678927e-05,
      "original": 0.047162839039180005,
      "originalMismatch": 0.04732274159032323,
      "panelVariance": 0.0003088481152799088,
      "spread": 0.001504514174742351,
      "trainingMean": 0.041231057021920994,
      "withinCost": 0.0013496849858087724
    }
  },
  "equalPerson": {
    "effects": {
      "calibratedMismatchGain": 0.005846670317639524,
      "calibratedMismatchReduction": 0.00023420730445111726,
      "originalGain": 0.11012579114881926,
      "originalReduction": 0.0049283963040882214,
      "trainingMeanGain": -0.05539946533511064,
      "trainingMeanReduction": -0.0020904217005656353
    },
    "terms": {
      "calibrated": 0.039824029559787734,
      "calibratedMismatch": 0.04005823686423885,
      "commonCost": 0.005472611901427131,
      "correctionEnergy": 0.0023246290050167578,
      "covariance": 0.00011266191469380422,
      "original": 0.044752425863875955,
      "originalMismatch": 0.04498663316832708,
      "panelVariance": 0.0003718674403811732,
      "spread": 0.0017715299326143343,
      "trainingMean": 0.0377336078592221,
      "withinCost": 0.0015462061032267258
    }
  },
  "files": {
    "eeg-fmri_connectomes_desikan.zip": {
      "bytes": 33881215,
      "md5": "def75312aec82a0520b255889235d413",
      "sha256": "b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346"
    }
  },
  "jackknife": {
    "calibratedMismatchGain": {
      "ci95": [
        -0.008049681683634308,
        0.015450015610536733
      ],
      "se": 0.005994930896570972
    },
    "calibratedMismatchReduction": {
      "ci95": [
        -0.0003494164672489784,
        0.0006692215695354141
      ],
      "se": 0.00025986141705135386
    },
    "originalGain": {
      "ci95": [
        0.05316138984385463,
        0.12103448324642377
      ],
      "se": 0.01731488280854736
    },
    "originalReduction": {
      "ci95": [
        0.0021516670069245537,
        0.0060639049169216724
      ],
      "se": 0.0009980382141856568
    },
    "trainingMeanGain": {
      "ci95": [
        -0.05810525375057568,
        -0.030371549275170218
      ],
      "se": 0.007075054616861684
    },
    "trainingMeanReduction": {
      "ci95": [
        -0.0023851705643214314,
        -0.0012628215463503624
      ],
      "se": 0.0002863187861675049
    }
  },
  "license": "CC BY 4.0",
  "limits": "Exploratory reuse of four acquisition groups. The absolute mismatch difference is inherited from the original model. Reference availability, registration, participant identity across sites and acquisition times are unverified. Scanner, montage, population, motion and processing may contribute. No prospective, causal or clinical claim.",
  "planSha256": "f46892b98dca2583c6ff651d72a234639d9e79a2735f5ef3066c5fa1ab245108",
  "protocol": "728ee5c8a813edf84e4f69ce65d6422cc38a67c8",
  "publicationDoi": "10.1016/j.neuroimage.2021.117864",
  "runtime": {
    "numericalThreads": 1,
    "numpy": "2.3.5",
    "python": "3.12.16",
    "scipy": "1.17.0"
  },
  "schema": "cerebro-connectome-calibration-v1"
}
`;
