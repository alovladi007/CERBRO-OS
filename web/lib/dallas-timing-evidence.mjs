// Exact bytes of the published Dallas timing aggregate, including the final newline.
export const dallasTimingText=`{
  "checks": {
    "byteExactEarlierReports": 2,
    "constantIntervalControl": true,
    "equalPairMargins": true,
    "independentPointCheck": true,
    "independentRefitsAndPairSums": 10,
    "noSelfAssignments": true,
    "originalForecasts": true,
    "persistenceInvariant": true
  },
  "codeLock": "cc56214f81f8aaf62841341118ac6b4c2122cabec12dae03605639547f91c5e3",
  "codeSha256": {
    "scripts/dallas_timing.py": "74dbd157047a008aea58a2e2f6eb18a274e77093068d681ca7019ace6825874f",
    "tests/test_dallas_timing.py": "b61742c2b2dbab9a42306c9daa63cbc7b78cd66fcbbf3fadafe58d888d8da1a0"
  },
  "commonReportSha256": "f7f38ee747f43f19625bdaf347e848f2eaf8bd46c7c4d276db4afb6dc9efc016",
  "design": {
    "bootstrap": {
      "distinctPeopleOnly": true,
      "draws": 5000,
      "interpolation": "linear",
      "pairedAcrossEndpoints": true,
      "percentiles": [
        2.5,
        97.5
      ],
      "refit": true,
      "rng": "PCG64",
      "seed": 4856004,
      "unit": "participant"
    },
    "bothObserved": 67,
    "descriptive": "C",
    "development": 154,
    "issued": 108,
    "nominalYears": 4.5,
    "penalty": 10,
    "primary": "H.ownMinusMismatched",
    "reference": "persistence",
    "rule": "bothMeasures"
  },
  "interpretation": "Negative own minus mismatched means lower apparent error using the recipient's realized interval. Only the nominal horizon was available at issue.",
  "limits": "Retrospective timing sensitivity in the same Dallas evaluation cohort. Observed outcomes only. Irregular visits, selective return, scanner changes, repeated testing and unknown curation timing limit interpretation. No causal, clinical or external validation claim.",
  "originalReportSha256": "e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5",
  "outcomes": {
    "C": {
      "contrasts": {
        "mismatchedMinusIssued": {
          "ci95": [
            0.029513,
            0.165733
          ],
          "difference": 0.097532
        },
        "ownMinusIssued": {
          "ci95": [
            -0.034518,
            0.181674
          ],
          "difference": 0.077377
        },
        "ownMinusMismatched": {
          "ci95": [
            -0.094348,
            0.048461
          ],
          "difference": -0.020156
        }
      },
      "lossMinusPersistence": {
        "issued": -0.130326,
        "mismatched": -0.032793,
        "own": -0.052949
      },
      "missing": 34,
      "observed": 74,
      "observedWithInterval": 74,
      "orderedAssignments": 5402,
      "publishedMedianYears": 5.305,
      "unit": "words"
    },
    "H": {
      "contrasts": {
        "mismatchedMinusIssued": {
          "ci95": [
            -0.001697,
            0.011947
          ],
          "difference": 0.003077
        },
        "ownMinusIssued": {
          "ci95": [
            -0.010439,
            0.015924
          ],
          "difference": 0.000495
        },
        "ownMinusMismatched": {
          "ci95": [
            -0.014828,
            0.009561
          ],
          "difference": -0.002581
        }
      },
      "lossMinusPersistence": {
        "issued": -0.074644,
        "mismatched": -0.071567,
        "own": -0.074149
      },
      "missing": 39,
      "observed": 69,
      "observedWithInterval": 69,
      "orderedAssignments": 4692,
      "publishedMedianYears": 5.08,
      "unit": "parts per thousand of baseline intracranial volume"
    }
  },
  "protocol": {
    "revision": "13519405ff80e05cd3b70abe6edf6e62ed9c7f71",
    "sha256": "9f3aa74b7cbf98e5b865cafdb4b5fc71b458242dc76c132690516bf4a1584050"
  },
  "schema": "cerebro.dallas-timing.v1",
  "software": {
    "numpy": "2.2.6",
    "python": "3.12.16"
  },
  "source": {
    "citation": "10.1038/s41597-025-04847-7",
    "correction": {
      "doi": "10.18112/openneuro.ds004856.v1.2.0",
      "file": "cognition/Construct4_EpisodicMemory.xlsx",
      "revision": "27484dafb59c66bd625932d4ca5299cda0c54b68"
    },
    "credit": "Dallas Lifespan Brain Study participants and Park DC et al.",
    "license": "CC0-1.0",
    "original": {
      "doi": "10.18112/openneuro.ds004856.v1.3.0",
      "revision": "077d0a4e4f32b7c18e3628893a96708ef24e1178"
    },
    "originalLinkedForecasts": "blocked",
    "study": "Dallas Lifespan Brain Study",
    "verifiedObjects": 9
  },
  "status": "measured"
}
`;
