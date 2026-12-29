// Exact aggregate from docs/NEONATAL-INTERVAL-RESULTS.json, including the trailing newline.
export const neonatalIntervalsText = `{
  "bootstrap": {
    "draws": 10000,
    "method": "linear",
    "paired": true,
    "percentiles": [
      2.5,
      97.5
    ],
    "scope": "Recording means and paired difference only.",
    "seed": 79037,
    "unit": "recording"
  },
  "checks": {
    "correctedObserverA": true,
    "fragmentationByTimeGrid": true,
    "generatedControls": 9,
    "identicalProcesses": 2,
    "indicesAndGreedyCardinality": true,
    "multiplicityTolerance": 1e-14,
    "reconciledPairTables": 3,
    "relabelings": 6,
    "reversalByTimeGrid": true,
    "sweepAndTimeGrid": true,
    "uniqueObserverAlignment": true,
    "verifiedBeforeAndAfter": true
  },
  "codeSha256": "a3ee929c865ce7d60784031a611078bf9ee7938c3b9440f5d826c5f581a7c48b",
  "control": {
    "differencePoints": {
      "bootstrap95": [
        26.387681710605758,
        45.779794430937294
      ],
      "defined": 57,
      "undefined": 22,
      "value": 35.97690374632333
    },
    "recordingMean": {
      "bootstrap95": [
        0.016839884410519014,
        0.06573165735183807
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.038529154042449644
    }
  },
  "coverage": {
    "activeRecordings": 57,
    "complete": 402825,
    "csvDataCells": 3653592,
    "csvPaddingCells": 2445117,
    "emptyRecordings": 22,
    "incomplete": 0,
    "missingRatings": [
      0,
      0,
      0
    ],
    "observers": 3,
    "positiveIntervals": 1379,
    "positiveRatings": 163713,
    "ratings": 1208475,
    "recordings": 79,
    "seconds": 402825,
    "unanimousPositiveSeconds": 39259
  },
  "descriptor": "10.1038/sdata.2019.39",
  "doi": "10.5281/zenodo.4940267",
  "files": {
    "annotations_2017.mat": "a82a2a31e8f03565cb065c373c56901aedf4931591bf12dd3a03dea04b511ac6",
    "annotations_2017_A_fixed.csv": "5e4ad607041b5facd8aadfa5cc504e81d9d535239d1f563ce858846e7df2b6f0",
    "annotations_2017_B.csv": "444a0ad579fcaa69d1caa520a72510da9fcd31ff734d5cefbf6fb04e95977c44",
    "annotations_2017_C.csv": "f8e1075bb07aca99bc37aaa28dc0a8feffb66681384d1ccaa4a60c6934de87e1"
  },
  "fragmentedIntervals": 122,
  "license": "CC BY 4.0",
  "limits": [
    "Secondary analysis of the same 79 recordings and three observers. No additional cohort.",
    "Marks need not represent distinct biological events. No reference truth, waveforms, diagnosis or clinical inference. Boundaries and fragmentation affect matching.",
    "Reversal preserves two observers' alignment and changes trends. No chance correction or test of a null.",
    "Intervals describe recording variation for this cohort and team. Independence of underlying people and generalization across sites or scoring teams are unestablished."
  ],
  "method": {
    "assignment": "Require distinct, strictly increasing intervals for all observers. Maximize trio count, then shared seconds, then prefer lexicographically earliest shared starts.",
    "commonTime": "Selected primary shared seconds divided by unanimous positive seconds. Duration breaks ties.",
    "control": "Reverse each observer alone within each complete block, rematch at one third and average the three fractions per recording. Difference is original minus reversal in percentage points.",
    "eligibility": {
      "any": "I > 0",
      "half": "2I >= U",
      "third": "3I >= U"
    },
    "fragmentedIntervals": "Overlaps two or more distinct runs of at least one other observer. Count once. Can overlap the unmatched categories.",
    "overlap": "I is the shared duration of all three marks. U is their union. Every rule requires I > 0.",
    "pooledFraction": "Three times all matched trios divided by all positive intervals.",
    "primary": "third",
    "recordingMean": "Mean of 3 times matched trios divided by positive intervals, among recordings with at least one mark. Include zero matches. Exclude zero denominators from ratios.",
    "suppression": "A null breakdown or fragmentation count conceals nonzero support below five recordings.",
    "transformation": "Maximal one-second positive runs within complete blocks. Each interval counts once.",
    "unmatched": "No common second, then no eligible primary trio, then unused by assignment."
  },
  "priorProtocol": "5640a28f4b61e2a7d73736eab1907c52b56b4609",
  "protocol": "99a6221819458bdf0043dd00e12a71db26c49205",
  "rules": {
    "any": {
      "eligibleCandidates": 343,
      "matchedIntervals": 702,
      "matchedTrios": 234,
      "pooledFraction": 0.5090645395213923,
      "positiveIntervals": 1379,
      "recordingMean": {
        "bootstrap95": [
          0.35119933483037735,
          0.5464066957111946
        ],
        "defined": 57,
        "undefined": 22,
        "value": 0.4478183761269125
      },
      "unmatchedIntervals": 677
    },
    "half": {
      "eligibleCandidates": 156,
      "matchedIntervals": 468,
      "matchedTrios": 156,
      "pooledFraction": 0.3393763596809282,
      "positiveIntervals": 1379,
      "recordingMean": {
        "bootstrap95": [
          0.25735617655734205,
          0.4498990163890197
        ],
        "defined": 57,
        "undefined": 22,
        "value": 0.35289359708079154
      },
      "unmatchedIntervals": 911
    },
    "third": {
      "eligibleCandidates": 185,
      "fractionOfUnanimousTime": 0.7061310782241015,
      "matchedIntervals": 546,
      "matchedTrios": 182,
      "pooledFraction": 0.39593908629441626,
      "positiveIntervals": 1379,
      "recordingMean": {
        "bootstrap95": [
          0.2983137764541781,
          0.5002275887841611
        ],
        "defined": 57,
        "undefined": 22,
        "value": 0.39829819150568296
      },
      "selectedCommonSeconds": 27722,
      "unmatchedBreakdown": null,
      "unmatchedIntervals": 833
    }
  },
  "runtime": {
    "implementation": "CPython",
    "numericalThreads": 1,
    "packages": {
      "mne": "1.10.2",
      "numpy": "2.3.5",
      "scikit-learn": "1.8.0",
      "scipy": "1.17.0"
    },
    "python": "3.12.16"
  },
  "schema": "cerebro-neonatal-intervals-v1",
  "source": "Nathan Stevenson, Karoliina Tapani, Leena Lauronen and Sampsa Vanhatalo. A dataset of neonatal EEG recordings with seizures annotations. Zenodo.",
  "supportingSha256": {
    "docs/NEONATAL-AGREEMENT-PLAN.md": "af0ce701851c097111d9649f3f401570adec7c5d2c6c8e81a33f976d3517c358",
    "docs/NEONATAL-INTERVAL-PLAN.md": "097fe737b69bc6abc3774cbf52ad5d4161ce00ff77eac653768468e88b839b67",
    "scripts/neonatal_agreement.py": "f06febdd69b1d157628f1a96aec2245c16d40a27d7e9a641733545cc46eff0e9",
    "scripts/neonatal_source.py": "b286dd57c3a22a9ecf561014d86d8ab0c4a38387cf0609b95c9b3e1d747af5ba",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "scripts/requirements-transfer.txt": "a572a98cdf5c62a8f4ec00748b187e3acb4acac621fb0c4136855dad127e1743",
    "web/lib/neonatal-agreement-evidence.mjs": "3a7c7ba1183041c551277e68d3c313c7fdac0b8cfc0a5a4c0c7703debf4c81d1"
  },
  "version": "v4",
  "votes": [
    328983,
    23230,
    11353,
    39259
  ]
}
`;
