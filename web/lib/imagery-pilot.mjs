// Exact published group summary, independent of the 327-file study and its worker.
import { sha256 } from './science.mjs';
import { pairedErrors } from './paired-errors.mjs';

export const pilotDigest='81addc10d6d9568f5819df5845bc78b984b871262d323f0dfa9218be175f9039';
export const pilotText=`{
  "attribution": "Uses information from Schalk G (2009), EEG Motor Movement/Imagery Dataset v1.0.0, PhysioNet.",
  "checks": {
    "annotations": 720,
    "featureComparisons": 4320,
    "featureTolerance": 1e-10,
    "independentReadersAgree": true,
    "reproducesArchive": true,
    "samplesFromThreeLeads": 1425600,
    "spectralDecisionsAgree": true,
    "spectralWindows": 720
  },
  "codeSha256": {
    "imagery_pilot.py": "dafa133abfa656137f8529a176341c93faa5b189ac061f421a856b94a74cb806",
    "imagery_pilot_source.py": "016b75f7b1392e53ebd52bf6b64c517c3a09d533e21901cebf973c18ba0bc99c"
  },
  "doi": "10.13026/C28G6P",
  "historical": {
    "balancedAccuracy": 0.5888888888888889,
    "confusion": [
      [
        8,
        37
      ],
      [
        0,
        45
      ]
    ],
    "recall": [
      0.17777777777777778,
      1.0
    ],
    "testTrials": 90,
    "trainingTrials": 270
  },
  "input": {
    "archiveBytes": 34289026,
    "archiveSha256": "084df384caf4acb7847cadbd24f52a9b472440c65b81e1b4df221a01476ca8ba",
    "manifestSha256": "b63e8a3ed2c0fd755c03e2dfa079af710d62e8556f8e3d1fb57af35ad1145114",
    "recordingBytes": 61706304,
    "recordings": 24,
    "referenceSha256": "f431d96cca9c79b07ab078ad0bb995c9674a8f706a8d998174956f8c8331ef24",
    "runs": [
      4,
      8,
      12
    ],
    "testPeople": 2,
    "trainingPeople": 6
  },
  "license": "ODC-By 1.0",
  "limits": "Same two held-out people and same recordings in each comparison. Subset of the 327-file study. The private archive binds these bytes only. No independent publisher manifest or new cohort. Instruction labels and cue order cannot establish voluntary movement or clinical performance.",
  "matched": {
    "cueHistory": {
      "balancedAccuracy": 0.7222222222222222,
      "confusion": [
        [
          31,
          14
        ],
        [
          11,
          34
        ]
      ],
      "recall": [
        0.6888888888888889,
        0.7555555555555555
      ]
    },
    "postCue": {
      "balancedAccuracy": 0.5888888888888889,
      "confusion": [
        [
          8,
          37
        ],
        [
          0,
          45
        ]
      ],
      "recall": [
        0.17777777777777778,
        1.0
      ]
    },
    "postMinusHistory": {
      "balancedAccuracyChange": -0.13333333333333333,
      "improved": 13,
      "lost": 25
    },
    "postMinusPre": {
      "balancedAccuracyChange": -0.03333333333333333,
      "improved": 12,
      "lost": 15
    },
    "preCue": {
      "balancedAccuracy": 0.6222222222222222,
      "confusion": [
        [
          21,
          24
        ],
        [
          10,
          35
        ]
      ],
      "recall": [
        0.4666666666666667,
        0.7777777777777778
      ]
    },
    "supported": true,
    "testTrials": 90,
    "trainingTrials": 270
  },
  "metric": "Pooled balanced accuracy. Actual rows and predicted columns in T1 (left), T2 (right) order.",
  "plan": "9407208aa2efa8077680a45d73517c0bdf534f66",
  "planSha256": "77e790d3127d99b503c0419261a1a29ad6e54c67a1cc3870e3a24020c9946960",
  "schema": "cerebro-imagery-pilot-v1",
  "software": {
    "mne": "1.10.2",
    "numpy": "2.3.5",
    "python": "3.12.16",
    "scikit-learn": "1.8.0",
    "scipy": "1.17.0"
  }
}
`;

function require(ok) {
  if (!ok) throw Error('The pilot aggregate could not be verified.');
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const close=(a,b)=>Number.isFinite(a) && Math.abs(a-b)<=1e-12;

function summarize(model) {
  const {confusion,recall}=model;
  require(Array.isArray(confusion) && confusion.length===2 && Array.isArray(recall) && recall.length===2);
  const support=confusion.map(row=>{
    require(Array.isArray(row) && row.length===2 &&
      row.every(n=>Number.isSafeInteger(n) && n>=0) && row[0]+row[1]===45);
    return row[0]+row[1];
  });
  const rates=support.map((n,i)=>confusion[i][i]/n);
  const balancedAccuracy=(rates[0]+rates[1])/2;
  const correct=confusion[0][0]+confusion[1][1];
  require(rates.every((v,i)=>close(recall[i],v)) && close(model.balancedAccuracy,balancedAccuracy));
  return {confusion:confusion.map(row=>[...row]),support,recall:rates,balancedAccuracy,correct,
    predictedRight:confusion[0][1]+confusion[1][1]};
}

function paired(control,post,observed) {
  // Only the measured paired improvements and losses identify joint counts.
  // Check the per-cue margins independently before displaying them.
  const margins=pairedErrors(control.confusion,post.confusion);
  const {improved:corrected,lost}=observed;
  const bothCorrect=post.correct-corrected;
  const bothWrong=margins.n-bothCorrect-corrected-lost;
  const change=post.balancedAccuracy-control.balancedAccuracy;
  require(margins.n===90 && bothCorrect+lost===control.correct && corrected-lost===margins.net &&
    close(observed.balancedAccuracyChange,change) && close(margins.pooledBalancedChange,change));
  const counts={bothCorrect,corrected,lost,bothWrong};
  for (const [key,n] of Object.entries(counts)) {
    const [lo,hi]=margins[key];
    require(Number.isSafeInteger(n) && n>=lo && n<=hi);
  }
  return {...counts,change,net:margins.net};
}

// Recompute scores and verify the design. Only checkedPilot also verifies
// the exact installed report against the committed fingerprint.
export function reconcilePilot(data) {
  const {input,checks,historical,matched}=data;
  require(data.schema==='cerebro-imagery-pilot-v1' &&
    data.plan==='9407208aa2efa8077680a45d73517c0bdf534f66' &&
    data.planSha256==='77e790d3127d99b503c0419261a1a29ad6e54c67a1cc3870e3a24020c9946960' &&
    input.archiveSha256==='084df384caf4acb7847cadbd24f52a9b472440c65b81e1b4df221a01476ca8ba' &&
    input.archiveBytes===34289026 && input.recordings===24 && same(input.runs,[4,8,12]) &&
    input.trainingPeople===6 && input.testPeople===2 && matched.supported===true);
  require(historical.trainingTrials===270 && historical.testTrials===90 &&
    matched.trainingTrials===historical.trainingTrials && matched.testTrials===historical.testTrials);
  const windows=2*(matched.trainingTrials+matched.testTrials);
  require(checks.independentReadersAgree===true && checks.reproducesArchive===true &&
    checks.spectralDecisionsAgree===true && checks.featureTolerance===1e-10 &&
    checks.spectralWindows===windows && checks.featureComparisons===windows*6 &&
    checks.samplesFromThreeLeads===1425600 && checks.annotations===720);
  const original=summarize(historical);
  require(same(original.confusion,[[8,37],[0,45]]));
  const models=Object.fromEntries(['postCue','preCue','cueHistory'].map(key=>[key,summarize(matched[key])]));
  require(same(original.confusion,models.postCue.confusion));
  const pairs={
    preCue:paired(models.preCue,models.postCue,matched.postMinusPre),
    cueHistory:paired(models.cueHistory,models.postCue,matched.postMinusHistory)
  };
  return {models,pairs,trainingTrials:matched.trainingTrials,testTrials:matched.testTrials};
}

export async function checkedPilot(text=pilotText) {
  require(typeof text==='string' && text.length===3277 && await sha256(text)===pilotDigest);
  return reconcilePilot(JSON.parse(text));
}
