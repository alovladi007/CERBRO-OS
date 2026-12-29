// Original sorted aggregate bytes, including the final line feed.
export const contextBudgetText = `{
  "attribution": "Uses information from Kemp B (2013), Sleep-EDF Database Expanded 1.0.0, PhysioNet.",
  "audit": {
    "amplitude": 2856,
    "epochs": 45446,
    "movement": 83,
    "unknown": 2672
  },
  "bootstrap": {
    "draws": 10000,
    "seed": 822,
    "unit": "participant"
  },
  "codeSha256": "7a5046f8eb544c4714ef2fd0656cf3c229ce1393e438699f92df6c40d6116c29",
  "counts": {
    "budget": 3963,
    "epochs": 39835,
    "errors": 9650,
    "nightsWithoutErrors": 0,
    "nightsWithoutSupport": 0,
    "priorUnsupported": 318,
    "priorUnsupportedErrors": 171,
    "supported": 37257,
    "supportedErrors": 8937,
    "unsupported": 2578,
    "unsupportedErrors": 713
  },
  "decomposition": {
    "matchedMinusRankPoints": 11.500927294463734,
    "packedMinusMatchedPoints": -2.1280314434893333
  },
  "doi": "10.13026/C2X676",
  "enumeratedCases": 8192,
  "epochSeconds": 30,
  "features": "1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a",
  "index": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "license": "ODC-By 1.0",
  "limits": "Secondary comparison on the same nights. Eligibility uses reference exclusions. Displayed signal duration assumes shared context. Human review time, corrections and clinical utility were not measured.",
  "means": {
    "expanded": {
      "coverage": 0.21217288574641333,
      "yield": 0.5439544973031752,
      "yieldDefined": 22,
      "yieldUndefined": 0
    },
    "matched": {
      "coverage": 0.21086564023029727,
      "yield": 0.542002377374118,
      "yieldDefined": 22,
      "yieldUndefined": 0
    },
    "packed": {
      "coverage": 0.18958532579540377,
      "yield": 0.4860260122744567,
      "yieldDefined": 22,
      "yieldUndefined": 0
    },
    "rank": {
      "coverage": 0.09585636728565984,
      "yield": 0.5336392306343174,
      "yieldDefined": 22,
      "yieldUndefined": 0
    }
  },
  "nights": 44,
  "parentAggregateSha256": "de1651c39febfd74f22adb4ee8b4415219f73ecae68db9f415baf9efe96fd6e1",
  "parentProtocol": "31ecb71b82ce1992735dfc10e6414b3a18fd0190",
  "people": 22,
  "planSha256": "da37a93eac57c73b9eaba27b08dd7f085c8bdbceab02bb5a868809c5e532bd6e",
  "policies": {
    "expanded": {
      "context": 5457,
      "coverage": 0.20580310880829014,
      "displaySeconds": 273060,
      "displayed": 9102,
      "emptyNights": 0,
      "episodes": 2138,
      "excess": 5139,
      "found": 1986,
      "missedSupported": 6951,
      "missedUnsupported": 713,
      "nightsOver": 44,
      "selected": 3645,
      "unused": 0,
      "yield": 0.5448559670781893
    },
    "matched": {
      "context": 5386,
      "coverage": 0.2029015544041451,
      "displaySeconds": 269910,
      "displayed": 8997,
      "emptyNights": 0,
      "episodes": 2128,
      "excess": 5034,
      "found": 1958,
      "missedSupported": 6979,
      "missedUnsupported": 713,
      "nightsOver": 44,
      "selected": 3611,
      "unused": 0,
      "yield": 0.5422320686790363
    },
    "packed": {
      "context": 352,
      "coverage": 0.1827979274611399,
      "displaySeconds": 118890,
      "displayed": 3963,
      "emptyNights": 0,
      "episodes": 176,
      "excess": 0,
      "found": 1764,
      "missedSupported": 7173,
      "missedUnsupported": 713,
      "nightsOver": 0,
      "selected": 3611,
      "unused": 0,
      "yield": 0.48850733868734425
    },
    "rank": {
      "context": 2306,
      "coverage": 0.09150259067357513,
      "displaySeconds": 118890,
      "displayed": 3963,
      "emptyNights": 0,
      "episodes": 1153,
      "excess": 0,
      "found": 883,
      "missedSupported": 8054,
      "missedUnsupported": 713,
      "nightsOver": 0,
      "selected": 1657,
      "unused": 0,
      "yield": 0.5328907664453832
    }
  },
  "primary": {
    "differencePoints": 9.372895850974396,
    "improved": 22,
    "intervalPoints": [
      7.916353889701553,
      10.939831803672192
    ],
    "tied": 0,
    "worsened": 0
  },
  "protocol": "c6a9324fd499d761ee98706117b7853379da62c0",
  "schema": "cerebro-sleep-context-budget-v1",
  "trailingSeconds": 430
}
`;
