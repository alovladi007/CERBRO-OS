// Aggregate computation, see docs/IMAGERY-RESAMPLING-PLAN.md.
export const stability = {
  "schema": "cerbro-imagery-resampling-v1",
  "protocol": "9aabb1f5ab3c676ce73a0f6f459f330a7ced7f14",
  "indexSha256": "7f5d16957d8ee7bce86cc7ccba0e5994f63f33781607eb3f838392d49311a208",
  "participants": 43,
  "trials": 1918,
  "attribution": "Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet",
  "doi": "10.13026/C28G6P",
  "license": "ODC-By-1.0",
  "blocks": 100,
  "perBlock": 10000,
  "seed": 20261221,
  "estimates": {
    "balanced": {
      "value": 0.03268247964688218,
      "bootstrap95": [
        6.420414475193044e-05,
        0.06669397438863402
      ],
      "lowerRange": [
        -0.0010572055598597771,
        0.001058435024896991
      ],
      "upperRange": [
        0.06521232338187595,
        0.06768666642592322
      ],
      "includeZero": 43
    },
    "pooled": {
      "value": 0.03232533889468196,
      "bootstrap95": [
        -0.0005205622071837585,
        0.06652806652806653
      ],
      "lowerRange": [
        -0.0015592718303326727,
        0.0005216416095926736
      ],
      "upperRange": [
        0.06507081558844706,
        0.06757571870891542
      ],
      "includeZero": 95
    }
  }
};
