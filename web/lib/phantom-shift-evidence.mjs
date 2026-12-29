// Aggregate of CC0 head-phantom measurements, Downey and Ferris, OpenNeuro ds004784 v1.0.4.
// Exact bytes from docs/PHANTOM-SHIFT-RESULTS.json for offline verification and export.
import { reference, walkingHash } from './phantom-replay.mjs';

export const PHANTOM_SHIFT_SHA256 = '22574c8c32da93210cbb88aeca860881095c9732746a5334f5f9ae9638863edf';
const text = String.raw`{
  "archiveSha256": "45f28b897fafb1c7e6733b582eafa2ee35f5793eca251ee555786a60d1c55dbe",
  "channels": [
    "A1",
    "A2",
    "A3",
    "A4"
  ],
  "comparisonSamplesPerCondition": 51200,
  "credit": "Downey RJ and Ferris DP. Sensors 2023, 23, 8214. doi:10.3390/s23198214",
  "dataset": "OpenNeuro ds004784 v1.0.4",
  "diagnosticFramesPerWindow": 2544,
  "framesPerCondition": 15360,
  "license": "CC0",
  "limits": {
    "adjustedUv": [
      21.95331918330785,
      16.485364127764704,
      15.486817063278513,
      14.400567223869341
    ],
    "dcUv": [
      8.44651303667242,
      2.3093813709079516,
      0.7907628774623329,
      2.3857658716306727
    ],
    "rawUv": [
      1138.6427137309422,
      464.1734000473168,
      208.36121396432185,
      680.3003542037808
    ],
    "shapeUvSquared": 0.0
  },
  "measuredSamples": 184320,
  "memberSha256": {
    "Brain.npz": "528dc8970907967d7f423f5f9c220deb9d98224040f574fd07e03a1412205c56",
    "Eyes.npz": "fb6dca008e33625ddc39409443aa6bb9000992762527c8e7b4ddc416d79aec74",
    "Walking.npz": "b46971b01a220b3a539a8a07cb77275a06031aea85e6bf6efda38b0c9d0e7b1a",
    "dataset_description.json": "9c1f40baa868ac7d283e26d2e5d3a5034b076da0d50751094e61a48646828358",
    "report.json": "3425062a00945d05bf3a70e1e8fbc3365e8adfd7cc5f5c87cc0297abdd37f9d0",
    "source-waveforms-readme.txt": "629fd6ffe57851aeeff55832004a64e61241eb36611eaaef99d00bfb9cc3183a",
    "sources.json": "d517339c2e5d6b56b67e89127a7fc062cef6f86bafe7c71ac935760770d5e095"
  },
  "original": {
    "excess": [
      15360,
      15360,
      15360,
      15360
    ],
    "limitsUv": [
      1138.294033797888,
      464.05047095517466,
      208.6071614005702,
      680.2046157542086
    ],
    "peakUv": [
      2234.5724910989265,
      871.6294410037603,
      732.9472107972751,
      2510.5897086030236
    ],
    "reproduced": true,
    "revision": "47cf1f4c477ec183a600961ecee5660072a009c13940c64a58b61de4bdf5c8b6"
  },
  "prefixFrames": 2560,
  "protocolCommit": "be942e320ca44607834281fcbcc9f1c399e053e4",
  "protocolSha256": "2b8773e01e32155a4ad6a7264d9c8f9416d8764cbe60c38929f4b6834cf0bea7",
  "sampleRateHz": 512,
  "schema": "cerebro-phantom-shift-v1",
  "scope": "Same programmed waveform and previously studied Walking segment. Digital perturbations only. No device identity or hardware failure established.",
  "scriptSha256": "30e0c9c578090534976a9956f464da377d83286036360a89ed8ce423e740d9f3",
  "software": {
    "numpy": "2.3.5",
    "python": "3.12.16"
  },
  "stress": {
    "alteredWindows": 66,
    "families": {
      "delay": {
        "both": 12,
        "dc": 12,
        "exact": 12,
        "exactOnControl": 0,
        "missed": 0,
        "newExact": 12,
        "scenarios": 4,
        "shape": 12,
        "windows": 12,
        "wrongChannels": 0,
        "wrongClass": 0
      },
      "flat": {
        "both": 12,
        "dc": 12,
        "exact": 12,
        "exactOnControl": 0,
        "missed": 0,
        "newExact": 12,
        "scenarios": 4,
        "shape": 12,
        "windows": 12,
        "wrongChannels": 0,
        "wrongClass": 0
      },
      "gain": {
        "both": 12,
        "dc": 12,
        "exact": 12,
        "exactOnControl": 0,
        "missed": 0,
        "newExact": 12,
        "scenarios": 4,
        "shape": 12,
        "windows": 12,
        "wrongChannels": 0,
        "wrongClass": 0
      },
      "step": {
        "both": 0,
        "dc": 12,
        "exact": 0,
        "exactOnControl": 0,
        "missed": 0,
        "newExact": 0,
        "scenarios": 4,
        "shape": 0,
        "windows": 12,
        "wrongChannels": 12,
        "wrongClass": 0
      },
      "swap": {
        "both": 18,
        "dc": 18,
        "exact": 18,
        "exactOnControl": 0,
        "missed": 0,
        "newExact": 18,
        "scenarios": 6,
        "shape": 18,
        "windows": 18,
        "wrongChannels": 0,
        "wrongClass": 0
      }
    },
    "scenarios": 22,
    "unchangedOutsideWindows": 44,
    "unchangedPersistentBiasWindows": 20,
    "unchangedShamWindows": 5,
    "unmodified": {
      "both": 0,
      "byWindow": [
        {
          "channels": [],
          "dc": [
            "A2",
            "A3",
            "A4"
          ],
          "shape": "none",
          "startSeconds": 5
        },
        {
          "channels": [],
          "dc": [
            "A2",
            "A3",
            "A4"
          ],
          "shape": "none",
          "startSeconds": 10
        },
        {
          "channels": [],
          "dc": [
            "A2",
            "A3"
          ],
          "shape": "none",
          "startSeconds": 15
        },
        {
          "channels": [],
          "dc": [
            "A2",
            "A3"
          ],
          "shape": "none",
          "startSeconds": 20
        },
        {
          "channels": [],
          "dc": [
            "A3",
            "A4"
          ],
          "shape": "none",
          "startSeconds": 25
        }
      ],
      "dc": 5,
      "shape": 0,
      "windows": 5
    }
  },
  "transfer": {
    "Brain": {
      "adjusted": {
        "channelExcess": [
          381,
          196,
          111,
          690
        ],
        "channelRmseUv": [
          10.853694304651656,
          6.856413317550331,
          5.92819877408593,
          7.740839868512762
        ],
        "excess": 1378,
        "rmseUv": 8.060353996800323,
        "windowExcess": [
          134,
          139,
          165,
          317,
          623
        ],
        "windowRmseUv": [
          6.71366352387432,
          7.113101861154107,
          7.678278131647067,
          8.520000979,
          9.880823094288733
        ]
      },
      "raw": {
        "channelExcess": [
          0,
          0,
          0,
          0
        ],
        "channelRmseUv": [
          7.828586370409276,
          6.32574503687562,
          5.844876790293592,
          6.026215621200626
        ],
        "excess": 0,
        "rmseUv": 6.553237257978489,
        "windowExcess": [
          0,
          0,
          0,
          0,
          0
        ],
        "windowRmseUv": [
          6.858583174949134,
          6.3150955166809535,
          6.164630686793686,
          6.2228862781283985,
          7.146818390669433
        ]
      },
      "startupOffsetUv": [
        6.353621886080427,
        2.2353256888807236,
        0.8370680171039726,
        4.106208466348226
      ]
    },
    "Eyes": {
      "adjusted": {
        "channelExcess": [
          128,
          128,
          128,
          128
        ],
        "channelRmseUv": [
          9.085541440028603,
          6.515793744484818,
          5.89606681369059,
          5.692169687648346
        ],
        "excess": 512,
        "rmseUv": 6.931216181227336,
        "windowExcess": [
          138,
          75,
          73,
          79,
          147
        ],
        "windowRmseUv": [
          6.654102773643829,
          6.581023118344825,
          6.856446828662994,
          6.905191287803953,
          7.611130659283697
        ]
      },
      "raw": {
        "channelExcess": [
          128,
          128,
          128,
          128
        ],
        "channelRmseUv": [
          1121.6852304963807,
          449.88813995609246,
          195.03324964943084,
          667.55821197458
        ],
        "excess": 512,
        "rmseUv": 697.1816530916433,
        "windowExcess": [
          119,
          71,
          72,
          102,
          148
        ],
        "windowRmseUv": [
          695.305256419645,
          696.1980230157068,
          697.3242455242577,
          698.1097601402453,
          698.9648486033967
        ]
      },
      "startupOffsetUv": [
        -1116.6893945476343,
        -448.2064833931512,
        -195.28091665329686,
        -666.3127368461503
      ]
    },
    "Walking": {
      "adjusted": {
        "channelExcess": [
          991,
          3700,
          5841,
          3570
        ],
        "channelRmseUv": [
          12.588370491599319,
          15.760508634706495,
          19.48007207212257,
          13.250278090692554
        ],
        "excess": 14102,
        "rmseUv": 15.507286847432457,
        "windowExcess": [
          3207,
          2879,
          2485,
          2623,
          2908
        ],
        "windowRmseUv": [
          16.11705993635256,
          15.443220792341709,
          14.719209985728163,
          15.215598132993513,
          15.998670827948395
        ]
      },
      "raw": {
        "channelExcess": [
          12800,
          12800,
          12800,
          12800
        ],
        "channelRmseUv": [
          2074.901857277752,
          657.2238075132361,
          548.2533449365976,
          2371.119430782993
        ],
        "excess": 51200,
        "rmseUv": 1632.478938284328,
        "windowExcess": [
          10240,
          10240,
          10240,
          10240,
          10240
        ],
        "windowRmseUv": [
          1635.6065065379548,
          1634.465528132623,
          1632.3404724742522,
          1631.4768862381513,
          1628.4959209097483
        ]
      },
      "startupOffsetUv": [
        2073.676946471037,
        654.2296497054499,
        543.4146905261063,
        2369.259894989788
      ]
    }
  }
}
`;
const sum = values => values.reduce((s,x)=>s+x,0);
const count = n => Number.isSafeInteger(n) && n>=0;
const nonnegative = n => Number.isFinite(n) && n>=0;
const vector = (values,n,test) => Array.isArray(values) && values.length===n && values.every(test);
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);
const check = ok => { if (!ok) throw Error('Head-phantom evidence verification failed.'); };

function checkErrors(x) {
  check(nonnegative(x.rmseUv) && count(x.excess));
  for (const [size,errors,counts] of [[4,x.channelRmseUv,x.channelExcess],[5,x.windowRmseUv,x.windowExcess]]) {
    check(vector(errors,size,nonnegative) && vector(counts,size,v=>count(v) && v<=51200/size));
    check(sum(counts)===x.excess && Math.abs(Math.hypot(...errors)/Math.sqrt(size)-x.rmseUv)<1e-7);
  }
}

function flagCounts(item,windows) {
  check(item.windows===windows && [item.dc,item.shape,item.both].every(count) &&
    item.both<=Math.min(item.dc,item.shape) && item.dc+item.shape-item.both<=windows);
}

function checkControls(stress) {
  const baseline = stress.unmodified;
  flagCounts(baseline,5);
  const validChannels = names => Array.isArray(names) && new Set(names).size===names.length &&
    names.every(name=>reference.channels.includes(name));
  check(vector(baseline.byWindow,5,(item,i)=>item.startSeconds===5*(i+1) &&
    item.shape==='none' && item.channels.length===0 && validChannels(item.dc)));
  check(baseline.shape===0 && baseline.dc===baseline.byWindow.filter(item=>item.dc.length).length);
  let total = 0;
  for (const name of ['swap','delay','gain','flat','step']) {
    const f = stress.families[name], n = name==='swap' ? 6 : 4;
    check(f.scenarios===n && [f.exact,f.wrongClass,f.wrongChannels,f.missed,f.newExact,f.exactOnControl].every(count));
    flagCounts(f,3*n);
    check(f.exact+f.wrongClass+f.wrongChannels+f.missed===f.windows && f.exactOnControl===0 &&
      f.newExact===f.exact && f.missed+(name==='step' ? f.dc : f.shape)===f.windows);
    total+=f.scenarios;
  }
  check(stress.scenarios===total && stress.alteredWindows===3*total && stress.unchangedOutsideWindows===2*total &&
    stress.unchangedShamWindows===5 && stress.unchangedPersistentBiasWindows===20);
}

export function reconcilePhantomShift(r) {
  check(r.schema==='cerebro-phantom-shift-v1' && r.license==='CC0' && r.dataset==='OpenNeuro ds004784 v1.0.4' &&
    r.protocolCommit==='be942e320ca44607834281fcbcc9f1c399e053e4' && r.memberSha256['Walking.npz']===walkingHash &&
    r.original.reproduced===true && r.original.revision===reference.revision &&
    same(r.original.limitsUv,reference.frozen_model.limits_uV) &&
    same(r.original.excess,reference.samples_over_limit) && same(r.original.peakUv,reference.peak_absolute_residual_uV));
  check(same(r.channels,reference.channels) && r.sampleRateHz===512 && r.framesPerCondition===reference.samples &&
    r.measuredSamples===3*4*reference.samples && r.prefixFrames===5*r.sampleRateHz &&
    r.comparisonSamplesPerCondition===(reference.samples-r.prefixFrames)*4 &&
    r.diagnosticFramesPerWindow===r.prefixFrames-16);
  for (const key of ['rawUv','adjustedUv','dcUv']) check(vector(r.limits[key],4,nonnegative));
  check(nonnegative(r.limits.shapeUvSquared));
  for (const name of ['Brain','Eyes','Walking']) {
    const item = r.transfer[name];
    check(vector(item.startupOffsetUv,4,Number.isFinite));
    checkErrors(item.raw);
    checkErrors(item.adjusted);
  }
  check(r.transfer.Eyes.raw.excess===512 && r.transfer.Eyes.adjusted.excess===512);
  checkControls(r.stress);
}

function freeze(value) {
  if (value && typeof value==='object') {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}

export async function readPhantomShift(raw=text) {
  if (!globalThis.crypto?.subtle) throw Error('Use HTTPS or localhost to verify the phantom study.');
  check(typeof raw==='string' && raw.length===text.length);
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw));
  const sha256 = Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  check(sha256===PHANTOM_SHIFT_SHA256);
  const report = freeze(JSON.parse(raw));
  reconcilePhantomShift(report);
  return Object.freeze({report,text:raw,sha256});
}
