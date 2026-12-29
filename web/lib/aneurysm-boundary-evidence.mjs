// Exact aggregate bytes, including the published final newline.
export const boundaryReportText=`{
  "bootstrapDrawsPerGroup": 10000,
  "checks": {
    "affineRejections": 453,
    "clippedShifts": 1,
    "exactShiftedForegrounds": 906,
    "identities": 151,
    "independentComparisons": 906,
    "maxDiceDiscrepancy": 0.0,
    "maxDistanceDiscrepancyMm": 0.0,
    "swaps": 906,
    "unclippedStepChecks": 905
  },
  "codeLock": "af6bee841b58c7b4ac85494507b218b7ab9a94126375da67f5b23b88c8a19320",
  "codeSha256": {
    "scripts/aneurysm_boundary.mjs": "5d0f81f74de5fc84f5dd80d92273e3bae79ca482180ecd22c6ea684156f70e61",
    "scripts/aneurysm_boundary.py": "72f54bcfd0c966a94fbe78c8af81d38fba51592219d2be1f9b63a1e861a8c90a",
    "tests/lesion-boundaries.test.mjs": "dd15917a16455fa19a448401764a712d9ec8c300e4483d53648ecec84ead4629",
    "tests/test_aneurysm_boundary.py": "b60177d1cd6d845f0739321a2cb4b6b7e26d63581930e459f7274b4dc0cd868f",
    "web/lib/lesion-boundaries.mjs": "eba38845c4702875d5dc4e2592faa6629d072451e67b7bc9ed9dca0cd0e9be64",
    "web/lib/lesion-masks.mjs": "fc6c5ea9d2501761318f57ed697f8cb7aa3a5b076b44cbac7052507bd09f5078"
  },
  "credit": "Di Noto et al., Lausanne University Hospital, 10.1007/s12021-022-09597-0",
  "dataset": "ds003949",
  "doi": "10.18112/openneuro.ds003949.v1.0.1",
  "exactPriorReplay": true,
  "followupReportSha256": "4a2ca35a7b68e1147aad6fbfe96fa340d0dd90d42ec033609e701367d6e62eed",
  "groups": {
    "primary": {
      "directions": 600,
      "expectedIdentifiers": 104,
      "identifiers": 77,
      "masks": 100,
      "meanHd95IntervalMm": [
        0.4630339953172172,
        0.4983835867924607
      ],
      "means": {
        "excessFraction": 0.09229314869896041,
        "hd95Mm": 0.48090164915995837,
        "missedFraction": 0.09230588106463394,
        "stepMm": 0.48090164915995837,
        "surfaceDice": 0.9077004851182027,
        "voxelDice": 0.8677856161651594
      },
      "seed": 394911,
      "visits": 85
    },
    "replication": {
      "directions": 300,
      "expectedIdentifiers": 52,
      "identifiers": 41,
      "masks": 50,
      "meanHd95IntervalMm": [
        0.4498093700324131,
        0.5065422199363632
      ],
      "means": {
        "excessFraction": 0.112928185098235,
        "hd95Mm": 0.47735638686311926,
        "missedFraction": 0.112928185098235,
        "stepMm": 0.47735638686311926,
        "surfaceDice": 0.887071814901765,
        "voxelDice": 0.8501038591586269
      },
      "seed": 394912,
      "visits": 44
    }
  },
  "headers": {
    "candidates": 151,
    "excludedNoUnits": 47,
    "framedBlocks": 151,
    "objects": 198
  },
  "inputsSha256": "45335e503fbbe8cae43323eada3b3989999fb069cea9975c2b53cda87271dc15",
  "license": "CC0",
  "method": "cerbro-voxel-centre-boundaries-v1",
  "methodAssignment": "unknown",
  "originalReportSha256": "00980df817baf79083787d548ee6f85ef3d12e3ce34f60384e805e6d004e1172",
  "plan": "0a7f1454608173e4ba78ba3945c7165f12791f4f",
  "planSha256": "833a59a48816725c417176f10f567b656dad0c7df9068564f478f94424c52961",
  "readerReportSha256": "e208b44d23d94fa7e89a01f275534816968e151c471be0f9f0511d06ae52b73e",
  "release": "1.0.1",
  "schema": "cerebro-aneurysm-boundary-v1",
  "scope": "synthetic-index-shifts",
  "status": "measured",
  "toleranceMm": 0.5,
  "verifiedInputs": 242,
  "verifiedListings": 3,
  "versions": {
    "nibabel": "5.3.2",
    "node": "v24.24.0",
    "numpy": "2.2.6",
    "python": "3.12.16",
    "scipy": "1.15.3"
  }
}
`;
