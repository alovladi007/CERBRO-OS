// Original aggregate bytes only. Preserve the numerical formatting and final LF.
export const sleepCheckpointText = String.raw`{
  "absoluteTolerance": 1e-08,
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "audit": {
    "amplitude": 2856,
    "epochs": 45446,
    "movement": 83,
    "unknown": 2672
  },
  "checkpointBytes": 3000,
  "checkpointSha256": "5ef4f420f46ab58da51dd441dda4e34422a3a91d599e8238600d3e8d46800e82",
  "classifier": "Combined EEG and horizontal EOG. Normal equations and augmented QR.",
  "codeSha256": "8380ba9a31e7b8af6a66c0eb5ccfea604946841c916f5ce8e6216e795a46748c",
  "coefficientBitsEqual": true,
  "decisions": 39835,
  "doi": "10.13026/C2X676",
  "evaluation": {
    "nights": 44,
    "people": 22
  },
  "featuresSha256": "1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a",
  "identicalDecisions": 39835,
  "indexSha256": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "indexedDigests": {
    "annotations": 197,
    "distinct": 394,
    "psg": 197
  },
  "license": "ODC-By 1.0",
  "limits": "This checks implementation agreement on previously studied, reference-filtered epochs. File digests cannot rule out the same people or re-encoded signals across studies. Other models' exposure is unresolved. No clinical inference.",
  "manifestSha256": "ab7df72e9f72afa846b17bed1630c4163b5e7d9771de5449e9bae460a7a9b5a1",
  "maxScoreSpread": 2.2681856393091948e-13,
  "planSha256": "c66a66314b137cb33939cadcd0cddee2ecceb8cf3225ea2f7a1144d02b0f7c36",
  "protocol": "69932cc724fe6a50cc0c87cbe92729b919f8ec5b",
  "samePathScoreBitsEqual": true,
  "scalarSha256": "0903f44781158d339642817739e259aecd4f11e8ec38fb0226e97b676121d6aa",
  "schema": "cerebro-sleep-checkpoint-v1",
  "scopes": {
    "full": {
      "agreements": 30185,
      "confusion": [
        [
          1836,
          1103,
          13,
          13,
          208
        ],
        [
          302,
          1132,
          506,
          86,
          1361
        ],
        [
          175,
          389,
          15788,
          2548,
          697
        ],
        [
          30,
          2,
          741,
          5598,
          5
        ],
        [
          53,
          312,
          972,
          134,
          5831
        ]
      ],
      "disagreements": 9650,
      "epochs": 39835
    },
    "sleepContext": {
      "agreements": 30094,
      "confusion": [
        [
          1745,
          1100,
          13,
          13,
          208
        ],
        [
          302,
          1132,
          506,
          86,
          1361
        ],
        [
          175,
          389,
          15788,
          2548,
          697
        ],
        [
          30,
          2,
          741,
          5598,
          5
        ],
        [
          53,
          312,
          972,
          134,
          5831
        ]
      ],
      "disagreements": 9647,
      "epochs": 39741
    }
  },
  "scorePositions": 199175,
  "stages": [
    "W",
    "1",
    "2",
    "3+4",
    "R"
  ],
  "trailingSeconds": 430,
  "training": {
    "epochs": 408916,
    "nights": 153,
    "people": 78
  },
  "transferProtocol": "bf91c130c4e16f5bf11f0f6bcbd38e94789e7b6c"
}
`;
