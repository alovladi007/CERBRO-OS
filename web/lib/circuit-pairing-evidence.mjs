// Exact bytes of docs/CIRCUIT-PAIRING-RESULTS.json, including its final newline.
// Based on Wirsich et al., Zenodo v1, doi:10.5281/zenodo.3905103, CC BY 4.0.
export const pairingText=String.raw`{
  "checks": {
    "distanceMax": 1.887379141862766e-15,
    "generated": true,
    "massMax": 1.9984014443252818e-15,
    "order": 96,
    "solverMax": 1.9984014443252818e-15,
    "templateMax": 4.440892098500626e-16,
    "tolerance": 1e-10
  },
  "dependencies": {
    "docs/CONNECTOME-CALIBRATION-PLAN.md": "f46892b98dca2583c6ff651d72a234639d9e79a2735f5ef3066c5fa1ab245108",
    "docs/CONNECTOME-PROTOCOL.md": "ddf4f1eb6ccce62e44030cd4852d6160273bd87e01c01eca42c986cf9aa7468e",
    "scripts/connectome.lock.json": "5f3d0bd51da9b8d093e1cc6d8def0862fccd643d63fc37218c7fc0e057025f9c",
    "scripts/connectome_calibration.py": "a8bfeb095a26a55796cd503dbe5e41ccb2087c76d697f7a8ef2dbfc20bbfe782",
    "scripts/connectome_contrasts.py": "b11d218909e879f01ab1a1403bdee200e560dc80b23bad537483ddb4105302c3",
    "scripts/connectome_fetch.py": "f9a96ef9edd0ce1b12cb780650590bff5505e9ab4dea65a3ff025f257f757f9c",
    "scripts/connectome_sessions.py": "dbfced9b8a73e99f4d04f833876bb482f0cd2f8a3cf47cc88d80ba0039a32b79",
    "scripts/connectome_study.py": "31d747988f20c9ef7bcd3690468986d2f48978f6c56470cb5a953ee0f05f44e9",
    "scripts/contrast_statistics.py": "bb6b6ca2251a80c317ae031f568e86aa64ae4c13f360769ff997fe7506995d6e",
    "scripts/graz_fetch.py": "48507d2382438a5ac26fae417aedf8b744382667a72f32035e05827d3913371d",
    "scripts/physionet_fetch.py": "ce818a0929d76101efe61177f1e5a64249ae66069b0421f0f72b8f9db44969ee",
    "web/lib/connectome-evidence.mjs": "2d22157ebd99ebcbb1da90e31b112f97929d7e2b56fddb5778b28b631be6466c"
  },
  "edges": 2278,
  "input": {
    "bytes": 33881215,
    "sha256": "b843986b0c373fb8a4e79c365bba3dbde1a1d35e65cde8bb732b59620a3df346"
  },
  "isolated": {
    "eeg": 0,
    "fmri": 0
  },
  "jackknife": {
    "critical": 1.959963984540054,
    "deletions": 72,
    "primary": {
      "centeredSquares": [
        2.0269786412457843e-08,
        5.202880349377337e-09,
        1.4836941357129807e-08,
        1.2244596168962261e-08
      ],
      "contributions": [
        1.9002924761679228e-08,
        5.002769566708978e-09,
        1.3188392317448716e-08,
        1.166152016091644e-08
      ],
      "deletionMeans": [
        0.00032332439633447896,
        0.0003233243963344939,
        0.00032332439633449284,
        0.0003233243963344704
      ],
      "interval": [
        -0.00010989241048188481,
        0.0007565412031508427
      ],
      "standardError": 0.00022103304460363696
    },
    "secondary": {
      "centeredSquares": [
        2.3951837519439305e-06,
        1.3118171904820799e-06,
        8.344905392846649e-07,
        3.8842560194515414e-06
      ],
      "contributions": [
        2.245484767447435e-06,
        1.261362683155846e-06,
        7.417693682530355e-07,
        3.699291447096706e-06
      ],
      "deletionMeans": [
        -0.08450873286794383,
        -0.08457019572190072,
        -0.08428493444513901,
        -0.08454953836639219
      ],
      "interval": [
        -0.09012270324255248,
        -0.07907162866777687
      ],
      "standardError": 0.0028192034807642073
    },
    "time": 1
  },
  "methodSha256": "719837c68791dfe53e641c6de90572bdd610fd2a819dd0d9f59ddc53e14ec351",
  "methods": {
    "scripts/circuit_pairing.py": "d30cd7c74a2f358240e9dfb58578fdb1c058c28a0ef069f695e10089cc838c53",
    "scripts/circuit_pairing_model.py": "a2d9038899f6ff799a600ef8a2847eb737e8a0b6dbb04ec07eb4c83bde0e807b",
    "tests/test_circuit_pairing.py": "116ba576f4c9997e7a6982a03314c4c781cdfac6360f676c0f45fc12f28a766c",
    "tests/test_circuit_pairing_model.py": "139bea9c9bdf610349f28607cf133a6d4c921688fed5b20b98de96679aebdbb1"
  },
  "orderedMismatches": 1382,
  "people": 72,
  "planSha256": "bdcf250a115034c0a1b586d5133b8fceb843165da0e224fc6729461d962cfffc",
  "protocol": "71c2fa82178a7a2873b876f4a23be8463b3af06d",
  "regions": 68,
  "runtime": {
    "numericalThreads": 1,
    "numpy": "2.3.5",
    "python": "3.12.16",
    "scipy": "1.17.0"
  },
  "schema": "cerbro-circuit-pairing-v1",
  "sessions": 121,
  "times": [
    {
      "equalGroup": {
        "mismatched": 0.0,
        "paired": 0.0,
        "primary": 0.0,
        "secondary": 0.0,
        "template": 0.0
      },
      "equalPerson": {
        "mismatched": 0.0,
        "paired": 0.0,
        "primary": 0.0,
        "secondary": 0.0,
        "template": 0.0
      },
      "groups": [
        {
          "means": {
            "mismatched": 0.0,
            "paired": 0.0,
            "primary": 0.0,
            "secondary": 0.0,
            "template": 0.0
          },
          "orderedMismatches": 240,
          "people": 16,
          "site": "64Ch1_5T"
        },
        {
          "means": {
            "mismatched": 0.0,
            "paired": 0.0,
            "primary": 0.0,
            "secondary": 0.0,
            "template": 0.0
          },
          "orderedMismatches": 650,
          "people": 26,
          "site": "64Ch3T"
        },
        {
          "means": {
            "mismatched": 0.0,
            "paired": 0.0,
            "primary": 0.0,
            "secondary": 0.0,
            "template": 0.0
          },
          "orderedMismatches": 72,
          "people": 9,
          "site": "64Ch7T"
        },
        {
          "means": {
            "mismatched": 0.0,
            "paired": 0.0,
            "primary": 0.0,
            "secondary": 0.0,
            "template": 0.0
          },
          "orderedMismatches": 420,
          "people": 21,
          "site": "256Ch3T"
        }
      ],
      "time": 0.0
    },
    {
      "equalGroup": {
        "mismatched": 0.11825575388947056,
        "paired": 0.11814691186950324,
        "primary": 0.00010884201996731735,
        "secondary": -0.035751659539128594,
        "template": 0.08239525233037465
      },
      "equalPerson": {
        "mismatched": 0.11921747347359747,
        "paired": 0.11908591292912399,
        "primary": 0.00013156054447348298,
        "secondary": -0.038891520430987495,
        "template": 0.0801943924981365
      },
      "groups": [
        {
          "means": {
            "mismatched": 0.12095171314611164,
            "paired": 0.12080515133958976,
            "primary": 0.00014656180652188044,
            "secondary": -0.025058553242803483,
            "template": 0.09574659809678628
          },
          "orderedMismatches": 240,
          "people": 16,
          "site": "64Ch1_5T"
        },
        {
          "means": {
            "mismatched": 0.1218023044624374,
            "paired": 0.12166060496145649,
            "primary": 0.00014169950098090467,
            "secondary": -0.05623307035773398,
            "template": 0.06542753460372251
          },
          "orderedMismatches": 650,
          "people": 26,
          "site": "64Ch3T"
        },
        {
          "means": {
            "mismatched": 0.11283984943317821,
            "paired": 0.1128693445208899,
            "primary": -2.9495087711689516e-05,
            "secondary": -0.029901876319196233,
            "template": 0.08296746820169366
          },
          "orderedMismatches": 72,
          "people": 9,
          "site": "64Ch7T"
        },
        {
          "means": {
            "mismatched": 0.117429148516155,
            "paired": 0.11725254665607679,
            "primary": 0.00017660186007821543,
            "secondary": -0.03181313823678064,
            "template": 0.08543940841929615
          },
          "orderedMismatches": 420,
          "people": 21,
          "site": "256Ch3T"
        }
      ],
      "time": 0.25
    },
    {
      "equalGroup": {
        "mismatched": 0.2781983819566531,
        "paired": 0.2778750575603186,
        "primary": 0.00032332439633447896,
        "secondary": -0.08459716595516467,
        "template": 0.19327789160515393
      },
      "equalPerson": {
        "mismatched": 0.281196551696757,
        "paired": 0.2808389473084781,
        "primary": 0.0003576043882789204,
        "secondary": -0.09281866388881321,
        "template": 0.18802028341966487
      },
      "groups": [
        {
          "means": {
            "mismatched": 0.27717037295536995,
            "paired": 0.27675662179296956,
            "primary": 0.00041375116240038867,
            "secondary": -0.05835423654318608,
            "template": 0.21840238524978348
          },
          "orderedMismatches": 240,
          "people": 16,
          "site": "64Ch1_5T"
        },
        {
          "means": {
            "mismatched": 0.29398366994700187,
            "paired": 0.2936461030393944,
            "primary": 0.000337566907607445,
            "secondary": -0.13723199626711732,
            "template": 0.1564141067722771
          },
          "orderedMismatches": 650,
          "people": 26,
          "site": "64Ch3T"
        },
        {
          "means": {
            "mismatched": 0.26721490392920927,
            "paired": 0.26712900292403885,
            "primary": 8.590100517041899e-05,
            "secondary": -0.06813391157157833,
            "template": 0.19899509135246052
          },
          "orderedMismatches": 72,
          "people": 9,
          "site": "64Ch7T"
        },
        {
          "means": {
            "mismatched": 0.27442458099503125,
            "paired": 0.2739685024848716,
            "primary": 0.00045607851015966316,
            "secondary": -0.07466851943877698,
            "template": 0.19929998304609461
          },
          "orderedMismatches": 420,
          "people": 21,
          "site": "256Ch3T"
        }
      ],
      "time": 1.0
    },
    {
      "equalGroup": {
        "mismatched": 0.2251428353405176,
        "paired": 0.22439873009373024,
        "primary": 0.0007441052467873632,
        "secondary": -0.06124290163064883,
        "template": 0.1631558284630814
      },
      "equalPerson": {
        "mismatched": 0.2299810335986599,
        "paired": 0.22923230228605618,
        "primary": 0.0007487313126037232,
        "secondary": -0.06956970794412332,
        "template": 0.15966259434193286
      },
      "groups": [
        {
          "means": {
            "mismatched": 0.20672515646631506,
            "paired": 0.20590391165724775,
            "primary": 0.0008212448090673119,
            "secondary": -0.040462130712713346,
            "template": 0.1654417809445344
          },
          "orderedMismatches": 240,
          "people": 16,
          "site": "64Ch1_5T"
        },
        {
          "means": {
            "mismatched": 0.2638938356513507,
            "paired": 0.26295737593519974,
            "primary": 0.0009364597161509725,
            "secondary": -0.1138699491596748,
            "template": 0.14908742677552494
          },
          "orderedMismatches": 650,
          "people": 26,
          "site": "64Ch3T"
        },
        {
          "means": {
            "mismatched": 0.2199339287854286,
            "paired": 0.21916957372225465,
            "primary": 0.0007643550631739604,
            "secondary": -0.04186865476936941,
            "template": 0.17730091895288524
          },
          "orderedMismatches": 72,
          "people": 9,
          "site": "64Ch7T"
        },
        {
          "means": {
            "mismatched": 0.21001842045897595,
            "paired": 0.20956405906021885,
            "primary": 0.00045436139875709713,
            "secondary": -0.048770871880837785,
            "template": 0.16079318717938107
          },
          "orderedMismatches": 420,
          "people": 21,
          "site": "256Ch3T"
        }
      ],
      "time": 4.0
    },
    {
      "equalGroup": {
        "mismatched": 0.14124567290390655,
        "paired": 0.14017343163058293,
        "primary": 0.0010722412733236153,
        "secondary": -0.04127868569485654,
        "template": 0.09889474593572639
      },
      "equalPerson": {
        "mismatched": 0.14230623426312838,
        "paired": 0.1413162792404456,
        "primary": 0.000989955022682787,
        "secondary": -0.04537328566904886,
        "template": 0.09594299357139674
      },
      "groups": [
        {
          "means": {
            "mismatched": 0.1349842229184303,
            "paired": 0.13245005520403355,
            "primary": 0.00253416771439674,
            "secondary": -0.033267246472966014,
            "template": 0.09918280873106754
          },
          "orderedMismatches": 240,
          "people": 16,
          "site": "64Ch1_5T"
        },
        {
          "means": {
            "mismatched": 0.15909828978582163,
            "paired": 0.15852350732986864,
            "primary": 0.0005747824559529935,
            "secondary": -0.06691245569792083,
            "template": 0.09161105163194781
          },
          "orderedMismatches": 650,
          "people": 26,
          "site": "64Ch3T"
        },
        {
          "means": {
            "mismatched": 0.14492983260998857,
            "paired": 0.14418028435717167,
            "primary": 0.0007495482528168951,
            "secondary": -0.030729923026767206,
            "template": 0.11345036133040447
          },
          "orderedMismatches": 72,
          "people": 9,
          "site": "64Ch7T"
        },
        {
          "means": {
            "mismatched": 0.12597034630138568,
            "paired": 0.12553987963125793,
            "primary": 0.0004304666701277493,
            "secondary": -0.03420511758177214,
            "template": 0.09133476204948579
          },
          "orderedMismatches": 420,
          "people": 21,
          "site": "256Ch3T"
        }
      ],
      "time": 16.0
    }
  ]
}
`;
