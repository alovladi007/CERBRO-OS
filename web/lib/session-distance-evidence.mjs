// Exact aggregate bytes from docs/SESSION-DISTANCE-RESULTS.json, including the terminal newline.
export const sessionDistanceText = `{
  "acquisition": "64Ch3T",
  "atlas": "desikan",
  "attribution": "Wirsich et al., Zenodo v1, CC BY 4.0. New analysis of relative distances among paired resting EEG and fMRI connectivity estimates.",
  "bootstrap": {
    "draws": 10000,
    "interpolation": "linear",
    "percentiles": [
      2.5,
      97.5
    ],
    "rejected": 0,
    "seed": 3905121,
    "unit": "person"
  },
  "checks": {
    "commonOrderInvariance": true,
    "explicitBootstrapDrawsPerAnalysis": 32,
    "explicitPermutations": 32,
    "generated": {
      "excludeAllCopies": true,
      "mismatchDetected": true,
      "positiveAndNegativeCoupling": true,
      "rejectedInvalidInputs": 5,
      "sharedPositions": true,
      "tiedMaxima": true
    },
    "heldTargetsAltered": 23,
    "pairedReaderAgreement": true,
    "priorWithinMse": {
      "eeg": 0.0005085114091310959,
      "fmri": 0.04249737716192762
    }
  },
  "coverage": {
    "dependentPairs": 69,
    "edges": 2278,
    "eegBands": [
      "delta",
      "theta",
      "alpha",
      "beta",
      "gamma"
    ],
    "pairedSessions": 69,
    "people": 26,
    "peoplePerTrainingFold": 22,
    "priorPairs": 72,
    "regions": 68,
    "sessions": 75,
    "triplets": 23,
    "twoSessionPeopleExcluded": 3
  },
  "doi": "10.5281/zenodo.3905103",
  "files": {
    "eeg-fmri_connectomes_desikan.zip": {
      "bytes": 33881215,
      "md5": "def75312aec82a0520b255889235d413",
      "sha256": "b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346"
    }
  },
  "license": "CC BY 4.0",
  "limits": "Exploratory reuse at one acquisition group. Simultaneous EEG includes all three sessions. Array position cannot establish chronology. Motion, preprocessing, duration or shared quality can affect both modalities. No new cohort, prospective forecast, quality decision or clinical use.",
  "method": {
    "comparisons": "Position only, position plus EEG and equal distance",
    "gain": "One minus mean position plus EEG MSE divided by mean position-only MSE",
    "minimumDenominator": 1e-14,
    "normalization": "Within person and modality",
    "permutation": "Reassign whole EEG triples across people with positions fixed",
    "permutationPercentiles": [
      2.5,
      50.0,
      97.5
    ],
    "primary": "Relative mean squared distances",
    "ranking": "Independent uniform tie breaking among maximal pairs",
    "sensitivity": "Relative correlation distances",
    "tieTolerance": 1e-12
  },
  "methodSha256": {
    "FMRI-REPEATABILITY.md": "9ba36d8dfb6fd436ea7d15c4e2cc71bd7b4d4dab3db3c4bef9aa5eec1b0bdf71",
    "connectome.lock.json": "5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c",
    "connectome_contrasts.py": "b11d218909e879f01ab1a1403bdee200e560dc80b23bad537483ddb4105302c3",
    "connectome_fetch.py": "f9a96ef9edd0ce1b12cb780650590bff5505e9ab4dea65a3ff025f257f757f9c",
    "connectome_sessions.py": "dbfced9b8a73e99f4d04f833876bb482f0cd2f8a3cf47cc88d80ba0039a32b79",
    "connectome_study.py": "31d747988f20c9ef7bcd3690468986d2f48978f6c56470cb5a953ee0f05f44e9",
    "contrast_statistics.py": "bb6b6ca2251a80c317ae031f568e86aa64ae4c13f360769ff997fe7506995d6e",
    "graz_fetch.py": "48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d",
    "physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "session_distance.py": "efaefd801dedbacd74de5bf09c2d9c30f3279040234a2a60ed003513d20454b8",
    "state_replay.py": "4e74f1628c988dfad9e263d70e33d836953639a2a8d39bedb949a486922b3ccc"
  },
  "patternSensitivity": {
    "conditional95": {
      "absoluteDifference": [
        -0.002516857046752943,
        0.0007774138045435996
      ],
      "equal": [
        0.012163163016568118,
        0.025645696776949577
      ],
      "gain": [
        -0.16134820687072324,
        0.046116283725160565
      ],
      "position": [
        0.010711996360600873,
        0.02403216641886929
      ],
      "positionPlusEeg": [
        0.011216173882938498,
        0.025066760764030978
      ]
    },
    "errorsAfterAddingEeg": {
      "higher": 16,
      "lower": 7,
      "tied": 0
    },
    "largestPair": {
      "actualTies": 0,
      "equal": {
        "credits": 7.666666666666666,
        "predictedTies": 23
      },
      "outOf": 23,
      "position": {
        "credits": 12.0,
        "predictedTies": 0
      },
      "positionPlusEeg": {
        "credits": 12.0,
        "predictedTies": 0
      }
    },
    "metrics": {
      "absoluteDifference": -0.00028872333019629853,
      "eegOverEqual": 0.10652749272284734,
      "equal": 0.018265882207958373,
      "gain": -0.01800993091069647,
      "position": 0.016031340243777403,
      "positionOverEqual": 0.12233419326482842,
      "positionPlusEeg": 0.0163200635739737
    },
    "slopes": {
      "mean": -0.0657815991993327,
      "negative": 23,
      "positive": 0,
      "tied": 0
    }
  },
  "permutation": {
    "atLeast": 7938,
    "draws": 19999,
    "mean": -0.026367804409246624,
    "quantiles": [
      -0.08850786840549688,
      -0.03175217411046449,
      0.07285368345952367
    ],
    "seed": 3905122,
    "upperTail": 0.39695
  },
  "planSha256": "e20cdbe6e94f2d33f1484de26c5240f1896eacf740a2ef3810b91502862ae13a",
  "primary": {
    "conditional95": {
      "absoluteDifference": [
        -0.0033729269122995623,
        0.0006074988814555347
      ],
      "equal": [
        0.015127361854176775,
        0.029390726532841496
      ],
      "gain": [
        -0.14728976251278053,
        0.028844069146046515
      ],
      "position": [
        0.014300814411177436,
        0.031382498564474906
      ],
      "positionPlusEeg": [
        0.014834893216080548,
        0.0332448488988276
      ]
    },
    "errorsAfterAddingEeg": {
      "higher": 15,
      "lower": 8,
      "tied": 0
    },
    "largestPair": {
      "actualTies": 0,
      "equal": {
        "credits": 7.666666666666666,
        "predictedTies": 23
      },
      "outOf": 23,
      "position": {
        "credits": 12.0,
        "predictedTies": 0
      },
      "positionPlusEeg": {
        "credits": 12.0,
        "predictedTies": 0
      }
    },
    "metrics": {
      "absoluteDifference": -0.0005195377459563597,
      "eegOverEqual": 0.01195507390541306,
      "equal": 0.021694670083915707,
      "gain": -0.024839521675061427,
      "position": 0.02091577095375258,
      "positionOverEqual": 0.03590278751187814,
      "positionPlusEeg": 0.02143530869970894
    },
    "slopes": {
      "mean": -0.013705251610875612,
      "negative": 19,
      "positive": 4,
      "tied": 0
    }
  },
  "protocol": "4a5aece194f83b8f11b38603baefba9e8f8afb67",
  "publicationDoi": "10.1016/j.neuroimage.2021.117864",
  "runtime": {
    "implementation": "CPython",
    "numericalThreads": 1,
    "numpy": "2.3.5",
    "python": "3.12.16",
    "scipy": "1.17.0"
  },
  "schema": "cerebro-session-distance-v1",
  "screen": {
    "beatsEqual": true,
    "passed": false,
    "permutation": false,
    "positiveLowerBound": false
  }
}
`;
