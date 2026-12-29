export const ivygapAgreement = {
  "amendment": "07dccd71ab490e3b2c75d778e3a62370f6986054",
  "collection": "IvyGAP-Radiomics",
  "contrast": {
    "reason": "All WT entries failed the Dice identity using precision and sensitivity.",
    "status": "withheld"
  },
  "coverage": {
    "absent": 2,
    "paired": 31,
    "people": 37,
    "table": 29,
    "unpaired": 6
  },
  "descriptor": "10.1002/mp.14556",
  "digests": {
    "archive": "9a84f3f256877781b6641dc1f03262085104e6a268d17f69b8fb8f06f347564d",
    "table": "c6a982ff8f43e83baf23fad27e3ac873b216dda47ea77da5638d5bac9f468ea3"
  },
  "doi": "10.7937/9j41-7d44",
  "license": "CC BY 3.0",
  "limits": "Derived from published segmentation statistics. Different workflows and atlas registration can affect agreement. No raw image, clinical inference or reference truth.",
  "method": {
    "diceBelow": 0.8,
    "draws": 10000,
    "maximumVolumeDifference": 0.1,
    "primary": "ET",
    "resamplingUnit": "person",
    "seed": 31047,
    "tolerance": 0.0001,
    "wilsonZ": 1.959963984540054
  },
  "policy": "https://www.cancerimagingarchive.net/data-usage-policies-and-restrictions/",
  "protocol": "f5d80446337e8d466f9af8196b93954700dc24af",
  "regions": {
    "ED": {
      "amongClose": {
        "cases": 4,
        "total": 5,
        "value": 0.8,
        "wilson95": [
          0.3755346297625253,
          0.9637758913675699
        ]
      },
      "counts": {
        "failed": 0,
        "missing": 0,
        "undefined": 0,
        "validated": 29,
        "zeroDice": 0
      },
      "joint": {
        "cases": 4,
        "total": 29,
        "value": 0.13793103448275862,
        "wilson95": [
          0.05497439964111963,
          0.3055899372035202
        ]
      },
      "means": {
        "dice": {
          "bootstrap95": [
            0.6230884431034482,
            0.6970281396551724
          ],
          "value": 0.6616931379310343
        },
        "loss": {
          "bootstrap95": [
            0.30297186034482765,
            0.3769115568965517
          ],
          "value": 0.3383068620689655
        },
        "mismatch": {
          "bootstrap95": [
            0.10055913635135391,
            0.17553111808150135
          ],
          "value": 0.1348633269178892
        },
        "residual": {
          "bootstrap95": [
            0.17104544376178743,
            0.23708128734967376
          ],
          "value": 0.20344353515107635
        }
      },
      "residualBounds": [
        0.19031814578649078,
        0.25483427481874893
      ],
      "roundingCorrections": 0,
      "status": "reported",
      "volumeClose": 5
    },
    "ET": {
      "amongClose": {
        "cases": 3,
        "total": 4,
        "value": 0.75,
        "wilson95": [
          0.3006418425824019,
          0.9544127391902995
        ]
      },
      "counts": {
        "failed": 0,
        "missing": 0,
        "undefined": 0,
        "validated": 28,
        "zeroDice": 1
      },
      "joint": {
        "cases": 3,
        "total": 28,
        "value": 0.10714285714285714,
        "wilson95": [
          0.0371183668293,
          0.2719585154867216
        ]
      },
      "means": {
        "dice": {
          "bootstrap95": [
            0.6493718857142858,
            0.7312651571428571
          ],
          "value": 0.6929959285714287
        },
        "loss": {
          "bootstrap95": [
            0.26873484285714283,
            0.35062811428571433
          ],
          "value": 0.30700407142857145
        },
        "mismatch": {
          "bootstrap95": [
            0.12465387928426933,
            0.2160993061488568
          ],
          "value": 0.16655769039296534
        },
        "residual": {
          "bootstrap95": [
            0.10865066397961774,
            0.17876949171471157
          ],
          "value": 0.1404463810356061
        }
      },
      "residualBounds": [
        0.12685479577409584,
        0.22362898932248293
      ],
      "roundingCorrections": 0,
      "status": "reported",
      "volumeClose": 4
    },
    "NET": {
      "amongClose": {
        "cases": 2,
        "total": 9,
        "value": 0.2222222222222222,
        "wilson95": [
          0.06322510711784672,
          0.547411030893011
        ]
      },
      "counts": {
        "failed": 0,
        "missing": 0,
        "undefined": 0,
        "validated": 28,
        "zeroDice": 1
      },
      "joint": {
        "cases": 2,
        "total": 28,
        "value": 0.07142857142857142,
        "wilson95": [
          0.01981206411530573,
          0.22645362568399052
        ]
      },
      "means": {
        "dice": {
          "bootstrap95": [
            0.5955300330357143,
            0.7549240625000002
          ],
          "value": 0.6816888571428572
        },
        "loss": {
          "bootstrap95": [
            0.24507593749999998,
            0.40446996696428567
          ],
          "value": 0.3183111428571429
        },
        "mismatch": {
          "bootstrap95": [
            0.1020403141876921,
            0.19010790827644278
          ],
          "value": 0.14361222406150037
        },
        "residual": {
          "bootstrap95": [
            0.12477459835785044,
            0.2365068995496581
          ],
          "value": 0.17469891879564245
        }
      },
      "residualBounds": [
        0.157792571815419,
        0.25456676536380624
      ],
      "roundingCorrections": 0,
      "status": "reported",
      "volumeClose": 9
    },
    "TC": {
      "amongClose": {
        "cases": 0,
        "total": 11,
        "value": 0.0,
        "wilson95": [
          0.0,
          0.2588329669680317
        ]
      },
      "counts": {
        "failed": 0,
        "missing": 0,
        "undefined": 0,
        "validated": 28,
        "zeroDice": 1
      },
      "joint": {
        "cases": 0,
        "total": 28,
        "value": 0.0,
        "wilson95": [
          0.0,
          0.12064330476584564
        ]
      },
      "means": {
        "dice": {
          "bootstrap95": [
            0.7943056767857143,
            0.86648129375
          ],
          "value": 0.8338222857142855
        },
        "loss": {
          "bootstrap95": [
            0.13351870625,
            0.20569432321428568
          ],
          "value": 0.16617771428571423
        },
        "mismatch": {
          "bootstrap95": [
            0.06630489853795404,
            0.14676541007182933
          ],
          "value": 0.10260924298742605
        },
        "residual": {
          "bootstrap95": [
            0.04901596012489948,
            0.07911368552447291
          ],
          "value": 0.06356847129828826
        }
      },
      "residualBounds": [
        0.05741668375329261,
        0.1541908773016798
      ],
      "roundingCorrections": 0,
      "status": "reported",
      "volumeClose": 11
    },
    "WT": {
      "counts": {
        "failed": 29,
        "missing": 0,
        "undefined": 0,
        "validated": 0,
        "zeroDice": 0
      },
      "status": "withheld"
    }
  },
  "released": "2023-04-23",
  "schema": "cerebro-ivygap-agreement-v1",
  "source": "Pati, S., Verma, R., Akbari, H., Bilello, M., Hill, V.B., Sako, C., Correa, R., Beig, N., Venet, L., Thakur, S., Serai, P., Ha, S.M., Blake, G.D., Shinohara, R.T., Tiwari, P., Bakas, S. (2020). Data from the Multi-Institutional Paired Expert Segmentations and Radiomic Features of the Ivy GAP Dataset. The Cancer Imaging Archive.",
  "stop": "6b0bdbb0ca884201f2e0ac0880a955da49516cf6",
  "version": "2"
};
