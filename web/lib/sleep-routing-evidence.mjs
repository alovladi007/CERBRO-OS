// Whole-group release from docs/SLEEP-ROUTING-RESULTS.json, including its final newline.
export const installedText=String.raw`{
  "attribution": "Kemp B (2013), Sleep-EDF Expanded 1.0.0, PhysioNet",
  "comparisons": [
    {
      "differencePoints": -9.090909091,
      "direction": "1to2",
      "intervalPoints": [
        -31.818181818,
        18.181818182
      ],
      "margin": 0.05,
      "paired": {
        "bothCorrect": 14,
        "neitherCorrect": 0,
        "personalOnly": 3,
        "pooledOnly": 5
      },
      "personal": {
        "abstainSwapped": 5,
        "abstainUnchanged": 5,
        "correct": 17,
        "falseAlarms": 0,
        "missedSwaps": 0
      },
      "pooled": {
        "abstainSwapped": 3,
        "abstainUnchanged": 3,
        "correct": 19,
        "falseAlarms": 0,
        "missedSwaps": 0
      }
    },
    {
      "differencePoints": 0.0,
      "direction": "1to2",
      "intervalPoints": null,
      "margin": 0,
      "paired": {
        "bothCorrect": 16,
        "neitherCorrect": 0,
        "personalOnly": 3,
        "pooledOnly": 3
      },
      "personal": {
        "abstainSwapped": 2,
        "abstainUnchanged": 2,
        "correct": 19,
        "falseAlarms": 1,
        "missedSwaps": 1
      },
      "pooled": {
        "abstainSwapped": 3,
        "abstainUnchanged": 3,
        "correct": 19,
        "falseAlarms": 0,
        "missedSwaps": 0
      }
    },
    {
      "differencePoints": 13.636363636,
      "direction": "1to2",
      "intervalPoints": null,
      "margin": 0.2,
      "paired": {
        "bothCorrect": 8,
        "neitherCorrect": 9,
        "personalOnly": 4,
        "pooledOnly": 1
      },
      "personal": {
        "abstainSwapped": 10,
        "abstainUnchanged": 10,
        "correct": 12,
        "falseAlarms": 0,
        "missedSwaps": 0
      },
      "pooled": {
        "abstainSwapped": 13,
        "abstainUnchanged": 13,
        "correct": 9,
        "falseAlarms": 0,
        "missedSwaps": 0
      }
    },
    {
      "differencePoints": 13.636363636,
      "direction": "2to1",
      "intervalPoints": null,
      "margin": 0.05,
      "paired": {
        "bothCorrect": 13,
        "neitherCorrect": 4,
        "personalOnly": 4,
        "pooledOnly": 1
      },
      "personal": {
        "abstainSwapped": 5,
        "abstainUnchanged": 5,
        "correct": 17,
        "falseAlarms": 0,
        "missedSwaps": 0
      },
      "pooled": {
        "abstainSwapped": 8,
        "abstainUnchanged": 8,
        "correct": 14,
        "falseAlarms": 0,
        "missedSwaps": 0
      }
    },
    {
      "differencePoints": 18.181818182,
      "direction": "2to1",
      "intervalPoints": null,
      "margin": 0,
      "paired": {
        "bothCorrect": 14,
        "neitherCorrect": 2,
        "personalOnly": 5,
        "pooledOnly": 1
      },
      "personal": {
        "abstainSwapped": 2,
        "abstainUnchanged": 2,
        "correct": 19,
        "falseAlarms": 1,
        "missedSwaps": 1
      },
      "pooled": {
        "abstainSwapped": 5,
        "abstainUnchanged": 5,
        "correct": 15,
        "falseAlarms": 2,
        "missedSwaps": 2
      }
    },
    {
      "differencePoints": 0.0,
      "direction": "2to1",
      "intervalPoints": null,
      "margin": 0.2,
      "paired": {
        "bothCorrect": 10,
        "neitherCorrect": 8,
        "personalOnly": 2,
        "pooledOnly": 2
      },
      "personal": {
        "abstainSwapped": 10,
        "abstainUnchanged": 10,
        "correct": 12,
        "falseAlarms": 0,
        "missedSwaps": 0
      },
      "pooled": {
        "abstainSwapped": 10,
        "abstainUnchanged": 10,
        "correct": 12,
        "falseAlarms": 0,
        "missedSwaps": 0
      }
    }
  ],
  "doi": "10.13026/C2X676",
  "draws": 10000,
  "eegValues": 272676000,
  "epochs": 45446,
  "indexSha256": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "lagSamples": [
    1,
    10,
    50
  ],
  "license": "ODC Attribution 1.0",
  "nights": 44,
  "node": "v24.24.0",
  "numpy": "2.3.5",
  "people": 22,
  "planCommit": "f4889eb9cba72c05778dd5c12c81716210ca733d",
  "python": "3.12.16",
  "retained": 43209,
  "schema": "cerebro-sleep-routing-v1",
  "seed": 714522,
  "sourcesSha256": {
    "docs/SLEEP-ROUTING-PLAN.md": "210d921b007b530205ab89a0a2bb02b9e116b337dcfec5962bcf248127a741d1",
    "scripts/sleep-routing-audit.mjs": "5fec2ec271335886cda41e70e85b0086f8b6e1e4ebb62af9197becd26b2db6d6",
    "scripts/sleep_routing.py": "1d97d0bb17417bb010de40ce64481c089bc709fca4b9702c89edafa5ae6f1b2a",
    "scripts/sleep_routing_scores.py": "832072fe35f93fb072eace50407ba1a5c28b769adb9029bd79c0be2002f7d2d6",
    "scripts/sleep_viewer_pairs.py": "d477c125136a8c416590a8a9471495e74982a7911ed8bda3e4660c723bcedb0a",
    "scripts/verify_edf_decoder.py": "32c7d39c72d0166969b4462066f171fee12ebc0810b1d3af43395861ce1e9ac7",
    "web/lib/telemetry-pairs.mjs": "06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1"
  },
  "sumsChecked": 272676,
  "tailSeconds": 430,
  "zeroEnergy": 2237
}
`;
