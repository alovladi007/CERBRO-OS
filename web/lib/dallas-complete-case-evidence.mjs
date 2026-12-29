// Byte-exact aggregate from docs/DALLAS-COMPLETE-CASE-RESULTS.json.
export const dallasCompleteCaseText = `{
  "baseline": {
    "codeSha256": {
      "dallas_forecast.py": "ca1c5e5535f775b53fe495a853584587216b2babddbb16cbaef153e67696400b",
      "dallas_source.py": "151594a96181460868173f60b0aabc865f561156a9037997e3acef6d2dccbc19",
      "dallas_tables.py": "0493c98ca897499351f430a0ff7f32bdaf846affc1a893ac16089f86787f8297"
    },
    "protocols": {
      "DALLAS-FORECAST-AMENDMENT.md": {
        "revision": "ab97b0eda5ca8f45fa85d56f82ad9898014858f3",
        "sha256": "de0c552d1d26f6932d2cbc576ab159eb164f4bc3d1e0c0def60923006968e8bc"
      },
      "DALLAS-FORECAST-PLAN.md": {
        "revision": "1838748aa98205268cb2b267272062dc2636ee05",
        "sha256": "f5f04187985d32ec852bbef00772bc1859e3d36d8f4bf2ec82c52a38f4f13c8c"
      }
    },
    "revision": "4893b47a9a96ae1e6354cffa160512b7d7e9d3c7",
    "sha256": "e82970d0bd0c74d61c24e15516099133ed556fa44609c159e953d913a1e4aff5"
  },
  "codeSha256": {
    "scripts/dallas_complete_case.py": "ec735cfedfc9f2c1a2211b98b35c673cfa85befa6ebae63f523166a0159d3dc9",
    "tests/test_dallas_complete_case.py": "d8889435a9b6bc4857dc6695671137dfce8bc5feac1509e6935d8ae01b20794d"
  },
  "common": 67,
  "design": {
    "bootstrap": {
      "draws": 5000,
      "independentlyCheckedRefits": 10,
      "interpolation": "linear",
      "pairedAcrossOutcomes": true,
      "percentiles": [
        2.5,
        97.5
      ],
      "refit": true,
      "rng": "PCG64",
      "seed": 4856003,
      "unit": "participant"
    },
    "development": 154,
    "direction": "negative favors both measures",
    "horizonYears": 4.5,
    "left": "bothMeasures",
    "penalty": 10,
    "right": "persistence"
  },
  "issued": 108,
  "limits": "Retrospective sensitivity in one previously evaluated Dallas cohort. Selective return, scanner change, repeated testing, unequal intervals and unknown curation timing limit inference. The tipping envelope holds forecasts fixed. No imputation, external validation, multiplicity adjustment, equivalence or clinical claim.",
  "outcomes": {
    "C": {
      "commonCI95": [
        -0.55,
        0.4
      ],
      "commonRange": [
        -0.15,
        -0.1
      ],
      "grid": 0.05,
      "missing": 34,
      "observed": 74,
      "publishedBounds": [
        -0.509537576,
        0.3309431934
      ],
      "publishedDifference": -0.1303256305,
      "shiftCI95": [
        -0.15,
        0.15
      ],
      "shiftRange": [
        -0.05,
        0.05
      ],
      "tipping": {
        "averageAtTie": 0.2836,
        "missingEnvelope": [
          -1.3349,
          1.3349
        ],
        "status": "reversal-inside-envelope",
        "zeroWidth": false
      },
      "unit": "words"
    },
    "H": {
      "commonCI95": [
        -0.13,
        -0.02
      ],
      "commonRange": [
        -0.08,
        -0.07
      ],
      "grid": 0.01,
      "missing": 39,
      "observed": 69,
      "publishedBounds": [
        -0.162666019,
        0.06728772034
      ],
      "publishedDifference": -0.07464388594,
      "shiftCI95": [
        -0.03,
        0.01
      ],
      "shiftRange": [
        -0.01,
        0.01
      ],
      "tipping": {
        "averageAtTie": 0.1321,
        "missingEnvelope": [
          -0.3184,
          0.3184
        ],
        "status": "reversal-inside-envelope",
        "zeroWidth": false
      },
      "unit": "parts per thousand of baseline intracranial volume"
    }
  },
  "precision": "Common effects use one grid cell. Shifts use that cell minus the published difference. Shift ranges and bootstrap intervals round outward. Tipping averages use four decimals.",
  "protocol": {
    "revision": "e3a4ed0a35194f2de595093acdf1dc7f863955a8",
    "sha256": "53d54271b1d11f99b7473725447de2225f420b6556189e42f8bbc31b2e5d592d"
  },
  "schema": "cerebro.dallas-complete-case.v1",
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
  }
}
`;
