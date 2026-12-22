// Separate training-only rebuild, 2026-12-20. Aggregate counts and replay checks.
export const rebuild = {
  "numpy": {
    "complete": false,
    "expected": 100,
    "maxAbsoluteError": 6.785299766498554e-09,
    "pairedByFold": [
      0,
      0,
      4,
      0,
      0
    ],
    "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
    "schema": "cerbro-numpy-replay-v1",
    "tolerance": 1e-06,
    "trainingSha256": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf",
    "verified": {
      "post": 4,
      "pre": 5
    }
  },
  "cpu": {
    "complete": false,
    "expected": 100,
    "maxAbsoluteError": 2.220446049250313e-16,
    "pairedByFold": [
      0,
      0,
      4,
      0,
      0
    ],
    "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
    "schema": "cerbro-validation-replay-v1",
    "tolerance": 1e-12,
    "trainingSha256": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf",
    "verified": {
      "post": 4,
      "pre": 5
    }
  },
  "folds": {
    "complete": false,
    "protocol": "58a79213e8192b7b19ccac95bfa0114fdd422f4c",
    "rows": [
      {
        "batchesPerEpoch": 34,
        "fold": 1,
        "pairs": 0,
        "post": 0,
        "pre": 0,
        "trainingTrials": 2154,
        "validationLeft": 267,
        "validationRight": 271
      },
      {
        "batchesPerEpoch": 34,
        "fold": 2,
        "pairs": 0,
        "post": 0,
        "pre": 0,
        "trainingTrials": 2152,
        "validationLeft": 275,
        "validationRight": 265
      },
      {
        "batchesPerEpoch": 34,
        "fold": 3,
        "pairs": 4,
        "post": 4,
        "pre": 5,
        "trainingTrials": 2153,
        "validationLeft": 275,
        "validationRight": 264
      },
      {
        "batchesPerEpoch": 34,
        "fold": 4,
        "pairs": 0,
        "post": 0,
        "pre": 0,
        "trainingTrials": 2156,
        "validationLeft": 266,
        "validationRight": 270
      },
      {
        "batchesPerEpoch": 34,
        "fold": 5,
        "pairs": 0,
        "post": 0,
        "pre": 0,
        "trainingTrials": 2153,
        "validationLeft": 270,
        "validationRight": 269
      }
    ],
    "schema": "cerbro-encoder-folds-v1",
    "trainingSha256": "0f7f4e6569cd3f7c3ff4e9de1e8423e17b79ea598ae5c74b14849e8f429540bf"
  }
};
