// Published group receipt, including its final LF. No per-recording counts.
export const sleepRepeatabilityText = String.raw`{
  "agreements": 30185,
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "bootstrap": {
    "draws": 10000,
    "duplicates": "exclude all same-code links from the mismatched reference",
    "seed": 823,
    "unit": "intact participant pair"
  },
  "checkpointOperatorSha256": "8380ba9a31e7b8af6a66c0eb5ccfea604946841c916f5ce8e6216e795a46748c",
  "checkpointReceiptSha256": "51f1213bc13dc354c764b1f7ee0b16a3962c7e6aa58a35f0bea838e26f6b5256",
  "checkpointSha256": "5ef4f420f46ab58da51dd441dda4e34422a3a91d599e8238600d3e8d46800e82",
  "codeSha256": "cc3c36b88258e7f3d2bd1d58ed3f315196ef7e75b53eca9be2509a4d7c1e3827",
  "deletion": {
    "maximum": 1.3941720114293545,
    "minimum": 0.5203403736583739,
    "negative": 0,
    "omissions": 22,
    "positive": 22,
    "zero": 0
  },
  "doi": "10.13026/C2X676",
  "license": "ODC-By 1.0",
  "limits": "Descriptive agreement with historical ratings, conditional on a shared checkpoint and retained epochs. Reused recordings and mismatched links are dependent. Stage bounds cover absent support and can be conservative. No intervention, identity or clinical inference.",
  "manifestSha256": "ab7df72e9f72afa846b17bed1630c4163b5e7d9771de5449e9bae460a7a9b5a1",
  "matchedPairs": 22,
  "mismatchedPairs": 462,
  "nights": 44,
  "observed": {
    "contrast": {
      "estimate": 1.0328474719128697,
      "interval": [
        -0.8124857422356802,
        2.9243044652034715
      ]
    },
    "matched": {
      "estimate": 7.066883852320012,
      "interval": [
        4.755531251798207,
        9.489306736358072
      ]
    },
    "mismatched": {
      "estimate": 8.09973132423288,
      "interval": [
        5.758119708457146,
        10.362273041997677
      ]
    }
  },
  "people": 22,
  "planSha256": "2adccf226e877e1e3ab12d6ec4e701c930cf184919ad1c2f968b504ffabf63be",
  "protocol": "a197d9f4bce929291a52a943cb1f186f350f6912",
  "retained": 39835,
  "schema": "cerebro-sleep-repeatability-v1",
  "stages": [
    "W",
    "1",
    "2",
    "3+4",
    "R"
  ],
  "standardized": {
    "contrastLower": {
      "estimate": 0.47495524539084516,
      "interval": [
        -2.034581091017697,
        2.649091894539764
      ]
    },
    "contrastUpper": {
      "estimate": 2.2419205191119813,
      "interval": [
        0.17814011679113786,
        4.665483074481373
      ]
    },
    "matchedLower": {
      "estimate": 4.785993295961301,
      "interval": [
        2.7267177991701077,
        7.119097540812342
      ]
    },
    "matchedUpper": {
      "estimate": 5.69508420505221,
      "interval": [
        3.2953941615466387,
        8.373677965631751
      ]
    },
    "mismatchedLower": {
      "estimate": 6.170039450443055,
      "interval": [
        4.848543165661957,
        7.620801960746341
      ]
    },
    "mismatchedUpper": {
      "estimate": 7.0279138150732825,
      "interval": [
        5.311802121334025,
        8.923083261005333
      ]
    },
    "nightStages": 220,
    "pairedStages": 110,
    "supportedNightStages": 219,
    "supportedPairedStages": 109
  },
  "unit": "percentage points"
}
`;
