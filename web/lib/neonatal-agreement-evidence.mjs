export const neonatalAgreement = {
  "all": {
    "cells": [
      [
        1010179,
        39130
      ],
      [
        30036,
        129130
      ]
    ],
    "close": {
      "beyond10": 56004,
      "within1": 2045,
      "within10": 13162,
      "within5": 7953
    },
    "control": {
      "displaced": 15982,
      "eligible": 69166,
      "excluded": 0,
      "observed": 7953
    },
    "disagreements": 69166,
    "pairSeconds": 1208475,
    "pooled": {
      "agreement": 0.9427658826206583,
      "controlDifference": -0.11608304658358153,
      "controlDisplaced": 0.23106728739554117,
      "controlObserved": 0.11498424081195964,
      "negativeAgreement": 0.9668986812307492,
      "positiveAgreement": 0.7887583759383799,
      "within1": 0.02956655003903652,
      "within10": 0.19029581008009716,
      "within5": 0.11498424081195964
    }
  },
  "bootstrap": {
    "draws": 10000,
    "seed": 79031,
    "unit": "recording"
  },
  "coverage": {
    "complete": 402825,
    "csvDataCells": 3653592,
    "csvPaddingCells": 2445117,
    "incomplete": 0,
    "missingRatings": [
      0,
      0,
      0
    ],
    "observers": 3,
    "ratings": 1208475,
    "recordings": 79,
    "seconds": 402825
  },
  "descriptor": "10.1038/sdata.2019.39",
  "doi": "10.5281/zenodo.4940267",
  "files": {
    "annotations_2017.mat": "a82a2a31e8f03565cb065c373c56901aedf4931591bf12dd3a03dea04b511ac6",
    "annotations_2017_A_fixed.csv": "5e4ad607041b5facd8aadfa5cc504e81d9d535239d1f563ce858846e7df2b6f0",
    "annotations_2017_B.csv": "444a0ad579fcaa69d1caa520a72510da9fcd31ff734d5cefbf6fb04e95977c44",
    "annotations_2017_C.csv": "f8e1075bb07aca99bc37aaa28dc0a8feffb66681384d1ccaa4a60c6934de87e1"
  },
  "license": "CC BY 4.0",
  "limits": "Derived retrospective annotation comparisons only. No reference truth. Nearby marks need not correspond to the same event. No waveform or clinical inference.",
  "means": {
    "agreement": {
      "bootstrap95": [
        0.9213844137189697,
        0.9606042823492064
      ],
      "defined": 79,
      "undefined": 0,
      "value": 0.9422797538227378
    },
    "controlDifference": {
      "bootstrap95": [
        -0.044217430246822495,
        0.1219093732549282
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.03750961538778056
    },
    "controlDisplaced": {
      "bootstrap95": [
        0.08805780282458657,
        0.21447928172727843
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.14785200187178354
    },
    "controlObserved": {
      "bootstrap95": [
        0.12498465589344666,
        0.25153918288839544
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.1853616172595641
    },
    "negativeAgreement": {
      "bootstrap95": [
        0.9288264389353369,
        0.9691813593107071
      ],
      "defined": 79,
      "undefined": 0,
      "value": 0.9507671842545823
    },
    "positiveAgreement": {
      "bootstrap95": [
        0.46610286650564137,
        0.6604941733180464
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.5649208215895619
    },
    "within1": {
      "bootstrap95": [
        0.036256034907207524,
        0.0825910191729982
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.05782192234490929
    },
    "within10": {
      "bootstrap95": [
        0.18588436578704662,
        0.3391902759191033
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.26045250078226734
    },
    "within5": {
      "bootstrap95": [
        0.12498465589344666,
        0.25153918288839544
      ],
      "defined": 57,
      "undefined": 22,
      "value": 0.1853616172595641
    }
  },
  "method": {
    "minimumControlSeconds": 22,
    "primarySeconds": 5,
    "resolutionHz": 1,
    "shift": "floor(length / 2) forward within complete blocks"
  },
  "pairs": {
    "AB": {
      "cells": [
        [
          334789,
          20094
        ],
        [
          4754,
          43188
        ]
      ],
      "close": {
        "beyond10": 20555,
        "within1": 630,
        "within10": 4293,
        "within5": 2510
      },
      "control": {
        "displaced": 5795,
        "eligible": 24848,
        "excluded": 0,
        "observed": 2510
      },
      "disagreements": 24848,
      "pairSeconds": 402825,
      "pooled": {
        "agreement": 0.9383156457518773,
        "controlDifference": -0.132203799098519,
        "controlDisplaced": 0.2332179652285898,
        "controlObserved": 0.10101416613007083,
        "negativeAgreement": 0.964217929628211,
        "positiveAgreement": 0.7765949795008271,
        "within1": 0.025354153251770765,
        "within10": 0.17277044430135222,
        "within5": 0.10101416613007083
      }
    },
    "AC": {
      "cells": [
        [
          344013,
          10870
        ],
        [
          6323,
          41619
        ]
      ],
      "close": {
        "beyond10": 13701,
        "within1": 643,
        "within10": 3492,
        "within5": 2287
      },
      "control": {
        "displaced": 3606,
        "eligible": 17193,
        "excluded": 0,
        "observed": 2287
      },
      "disagreements": 17193,
      "pairSeconds": 402825,
      "pooled": {
        "agreement": 0.9573189350214113,
        "controlDifference": -0.07671726865584831,
        "controlDisplaced": 0.20973652067701973,
        "controlObserved": 0.1330192520211714,
        "negativeAgreement": 0.9756203392137761,
        "positiveAgreement": 0.8288078382172835,
        "within1": 0.037398941429651604,
        "within10": 0.20310591519804572,
        "within5": 0.1330192520211714
      }
    },
    "BC": {
      "cells": [
        [
          331377,
          8166
        ],
        [
          18959,
          44323
        ]
      ],
      "close": {
        "beyond10": 21748,
        "within1": 772,
        "within10": 5377,
        "within5": 3156
      },
      "control": {
        "displaced": 6581,
        "eligible": 27125,
        "excluded": 0,
        "observed": 3156
      },
      "disagreements": 27125,
      "pairSeconds": 402825,
      "pooled": {
        "agreement": 0.9326630670886862,
        "controlDifference": -0.12626728110599078,
        "controlDisplaced": 0.24261751152073732,
        "controlObserved": 0.11635023041474654,
        "negativeAgreement": 0.9606815108156648,
        "positiveAgreement": 0.7657012550638761,
        "within1": 0.028460829493087557,
        "within10": 0.19823041474654376,
        "within5": 0.11635023041474654
      }
    }
  },
  "protocol": "5640a28f4b61e2a7d73736eab1907c52b56b4609",
  "schema": "cerebro-neonatal-agreement-v1",
  "source": "Nathan Stevenson, Karoliina Tapani, Leena Lauronen and Sampsa Vanhatalo. A dataset of neonatal EEG recordings with seizures annotations. Zenodo.",
  "version": "v4",
  "votes": [
    328983,
    23230,
    11353,
    39259
  ]
};
