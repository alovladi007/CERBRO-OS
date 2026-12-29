// Public group results only. Preserve the final LF for the exact reviewed export.
import { sha256 } from './science.mjs';

export const decoderStudyDigest = 'cb059b847c0a5d011531e682bb0578a09847534e3e907201d936e1fd2fa57d1d';
export const decoderStudyScripts = 'eb63ca71a3dda88606b24313a0c599e1afd4d1ff';
export const decoderStudyText = `{
  "attribution": "Kemp B (2013), Sleep-EDF Expanded 1.0.0, PhysioNet",
  "calibratedValues": 396000,
  "classifications": {
    "delay": {
      "ambiguous": 0,
      "distinguishable": 44,
      "miss": 0
    },
    "exchange": {
      "ambiguous": 0,
      "distinguishable": 44,
      "miss": 0
    }
  },
  "codesBothDistinguishableBothNights": 22,
  "comparisons": {
    "contrast": {
      "compared": 131956,
      "failures": 93812,
      "intervals": 633
    },
    "delay": {
      "compared": 131956,
      "failures": 88833,
      "intervals": 5149
    },
    "exchange": {
      "compared": 132000,
      "failures": 93844,
      "intervals": 590
    },
    "restore": {
      "compared": 132000,
      "failures": 0,
      "intervals": 0
    },
    "sham": {
      "compared": 132000,
      "failures": 0,
      "intervals": 0
    }
  },
  "delaySamples": 1,
  "doi": "10.13026/C2X676",
  "eegValues": 264000,
  "eogValues": 132000,
  "framesPerNight": 3000,
  "indexSha256": "1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf",
  "license": "ODC Attribution 1.0",
  "nights": 44,
  "nightsBothDistinguishable": 44,
  "node": "v24.24.0",
  "planCommit": "fe55d964d95f74723f251f18d9b77ab2bf1fa030",
  "python": "3.12.16",
  "recoveredDigitalValues": 396000,
  "sampleRateHz": 100,
  "schema": "cerebro-edf-decoder-v1",
  "sourcesSha256": {
    "EDF-DECODER-PLAN.md": "b7976ca72115a7dc919db5f9af06c4e1fe10a02dd9b8ffd3baa3916897c30645",
    "SLEEP-TELEMETRY-VIEWER-PLAN.md": "8835a2931ad66bf937d8ed4f2f9e8d28944888cd53bfc86ec537ab92484aa6de",
    "edf-decoder-audit.mjs": "a4b5b1ab32c4caa93f87df4c375e2239c17c03c15453efa9293a1a621846324e",
    "edf-window.mjs": "433b85ad5474a58d5234cd6e98b1e4ecb42e5bf42bbf59ad5b9e653932412061",
    "recording-replay.mjs": "fd68f0f191ae80eaa9e7e5c5a96ed48a32e9ea4a89af1d7f696a69de2fa95aa0",
    "sleep_viewer_pairs.py": "d477c125136a8c416590a8a9471495e74982a7911ed8bda3e4660c723bcedb0a",
    "telemetry-pairs.mjs": "06e586c801e1b241f3e7602453496a641a847cb92cd6e4d20a46cc42355500b1",
    "verify_edf_decoder.py": "32c7d39c72d0166969b4462066f171fee12ebc0810b1d3af43395861ce1e9ac7"
  },
  "startFrame": 975,
  "studyCodes": 22,
  "timestampChecks": 132000,
  "toleranceMicrovolts": 1
}
`;

export const decoderConditions = Object.freeze(['sham', 'exchange', 'delay', 'contrast', 'restore']);

function requireStudy(value) {
  if (!value) throw Error('Inconsistent EDF decoder evidence.');
}

function freeze(record) {
  for (const value of Object.values(record)) {
    if (value && typeof value === 'object') freeze(value);
  }
  return Object.freeze(record);
}

export async function verifiedDecoderStudy(text = decoderStudyText) {
  requireStudy(typeof text === 'string' && text.length <= 4096 && await sha256(text) === decoderStudyDigest);
  const study = JSON.parse(text);
  const { nights, studyCodes, framesPerNight, timestampChecks, comparisons, classifications } = study;
  requireStudy(study.schema === 'cerebro-edf-decoder-v1' && nights === 44 && studyCodes * 2 === nights &&
    framesPerNight * nights === timestampChecks && study.calibratedValues === timestampChecks * 3 &&
    study.recoveredDigitalValues === study.calibratedValues && study.eegValues === timestampChecks * 2 &&
    study.eogValues === timestampChecks && study.delaySamples === 1 && study.toleranceMicrovolts === 1 &&
    study.nightsBothDistinguishable === nights && study.codesBothDistinguishableBothNights === studyCodes);
  for (const key of decoderConditions) {
    const { compared, failures, intervals } = comparisons[key];
    const lag = key === 'delay' || key === 'contrast' ? study.delaySamples : 0;
    requireStudy(compared === nights * (framesPerNight - lag) &&
      Number.isSafeInteger(failures) && Number.isSafeInteger(intervals) &&
      0 <= intervals && intervals <= failures && failures <= compared);
    if (key === 'sham' || key === 'restore') requireStudy(failures === 0);
    if (key === 'exchange' || key === 'delay') {
      const { distinguishable, ambiguous, miss } = classifications[key];
      requireStudy(distinguishable === nights && ambiguous === 0 && miss === 0);
    }
  }
  return freeze(study);
}

// Each interval is a contiguous series within one recording. Retain distinct
// denominators for frames, affected intervals and paired study codes.
export function decoderCondition(study, key) {
  requireStudy(decoderConditions.includes(key));
  const { compared, failures, intervals } = study.comparisons[key];
  return Object.freeze({
    compared, failures, intervals,
    percent: 100 * failures / compared,
    framesPerInterval: intervals ? failures / intervals : null,
    skippedPerNight: study.framesPerNight - compared / study.nights,
    classification: study.classifications[key] ?? null
  });
}
