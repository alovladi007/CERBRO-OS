export const holdout = {
  "doi": "10.48324/dandi.001261/0.250917.2023",
  "excludedSweeps": {
    "duplicateWithinSubject": 15
  },
  "files": 80,
  "filesByStatus": {
    "holdout": 81,
    "otherSpecies": 58,
    "overlap": 13
  },
  "idsByStatus": {
    "holdout": 21,
    "otherSpecies": 9,
    "overlap": 6
  },
  "license": "CC0-1.0",
  "manifestSha256": "2397d026a4538478c0832f4e9132a310513d6b11081d032a7c0df69144f70cde",
  "modelSha256": "8924ff64326df9bdca3aeacb5147e9d3e6265709ed6450c6935c583a5bbdc4ee",
  "omittedFiles": 1,
  "results": {
    "original": [
      {
        "betterGroups": 21,
        "leadMs": 0.5,
        "nrmse": 0.10164011648738212,
        "pairedBootstrap95Pct": [
          25.886727871321924,
          29.612689561651674
        ],
        "persistenceNrmse": 0.141517309939787,
        "reductionPct": 28.178315055149007
      },
      {
        "betterGroups": 20,
        "leadMs": 2.0,
        "nrmse": 0.2637611433539737,
        "pairedBootstrap95Pct": [
          8.529975282245903,
          11.810435352426023
        ],
        "persistenceNrmse": 0.29446246832168166,
        "reductionPct": 10.426226860996312
      }
    ],
    "pooled": [
      {
        "betterGroups": 20,
        "leadMs": 0.5,
        "nrmse": 0.12127939604361594,
        "pairedBootstrap95Pct": [
          12.607174159394459,
          15.368902460074523
        ],
        "persistenceNrmse": 0.141517309939787,
        "reductionPct": 14.300663222599352
      },
      {
        "betterGroups": 20,
        "leadMs": 2.0,
        "nrmse": 0.2663425796215976,
        "pairedBootstrap95Pct": [
          7.513744438360257,
          11.042151763665304
        ],
        "persistenceNrmse": 0.29446246832168166,
        "reductionPct": 9.549566320066594
      }
    ]
  },
  "samples": 59151000,
  "schema": "cerbro-frozen-evaluation-v1",
  "scope": "Held-out mouse IDs, shared investigators, no parameter updates",
  "subjects": 21,
  "sweeps": 1422,
  "windows": 11814558
};
