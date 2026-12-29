// The browser only chooses a published method. No client-provided commands,
// paths, source files, project contents or credentials enter the worker.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { donorReportText } from '../web/lib/state-donors-evidence.mjs';
import { motionReportText } from '../web/lib/epi-motion-evidence.mjs';
import { neonatalIntervalsText } from '../web/lib/neonatal-intervals-evidence.mjs';
import { neonatalAgreement } from '../web/lib/neonatal-agreement-evidence.mjs';
import { CHB_ANNOTATIONS } from '../web/lib/event-review.mjs';
import { evidence as EEG } from '../web/lib/eeg-reliability-imagery.mjs';
import { evidence as archive } from '../web/lib/eeg-reliability-evidence.mjs';

const canonical = x => Array.isArray(x) ? '[' + x.map(canonical).join(',') + ']' :
  x && typeof x === 'object' ? '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}' :
  JSON.stringify(x);
export const fingerprint = x => createHash('sha256').update(canonical(x)).digest('hex');
const lock = JSON.parse(readFileSync(new URL('./replay-source.json', import.meta.url), 'utf8'));
// Both scopes use the same frozen Python entry point. Keep the existing method pin stable.
export const sourceMethod = kind => kind === 'eeg-archive' ? 'eeg-integrity' : kind;
const studies = {
  'epi-motion': ['Water phantom motion recovery · 24 digital transformations', 'water-motion-v1', motionReportText,
    '6d3eafa635da7e8ccd5f6d0e3c481cd8b2b00ac49bc843f75ec1b4de2d9f66c1'],
  'state-donors': ['Matched fMRI donor budgets · 121 sessions', 'desikan-budget-v1', donorReportText,
    '5dfa6ec210b46e1594a81be1f0af9c13a657f70c39d73a633240ccfb2592d8b2'],
  'neonatal-intervals': ['Neonatal observer intervals · 79 recordings', 'interval-overlap-v1', neonatalIntervalsText,
    '24e233bc1df71dd73dece01882de14016b9934bdc6acfe7752d9b024c81a7cd7']
};
export const repeatedStudy = kind => Object.hasOwn(studies,kind);
const definitions = {
  'chb-annotations': ['CHB-MIT annotation counts', CHB_ANNOTATIONS, CHB_ANNOTATIONS.manifestSha256, 300],
  'eeg-integrity': ['EEGMMIDB imagery quality and routing', EEG, EEG.source.indexSha256, 7200],
  'eeg-archive': ['EEGMMIDB all runs and routing', archive, archive.source.indexSha256, 7200],
  'neonatal-agreement': ['Neonatal observer agreement', neonatalAgreement, fingerprint(neonatalAgreement.files), 600, 'three-observers-v4']
};

for (const [kind, [label,scope,text,sha]] of Object.entries(studies)) {
  if (createHash('sha256').update(text).digest('hex')!==sha) throw Error('The installed study reference changed.');
  const reference=JSON.parse(text);
  definitions[kind]=[label,reference,fingerprint(reference.files),900,scope];
}

// A one-pass interval report cannot honestly claim two verified processes.
// Preserve Python number formatting. Only promote the unique count after exact equality.
export function repeatedMatch(kind, first, second) {
  if (!repeatedStudy(kind) || typeof first!=='string' || first!==second) return false;
  let text=first;
  if (kind==='neonatal-intervals') {
    const token='    "identicalProcesses": 1,';
    const lines=first.split('\n');
    if (lines.filter(s=>s===token).length!==1) return false;
    lines[lines.indexOf(token)]='    "identicalProcesses": 2,';
    text=lines.join('\n');
  }
  return text===studies[kind][2] && exactReport(kind,JSON.parse(text));
}
export const availableMethods=()=>getMethods(Object.keys(definitions).join(','));

export function getMethods(list) {
  if (list == null || list === '') return [];
  const keys = list.split(',');
  if (new Set(keys).size !== keys.length || keys.some(k => !Object.hasOwn(definitions, k))) throw Error('Unknown or repeated REPLAY_METHODS entry.');
  return keys.map(kind => {
    const [label, expected, manifest, wallSeconds, scope=expected.scope] = definitions[kind];
    const spec = { kind, scope, manifest, expected: fingerprint(expected),
      code: fingerprint(repeatedStudy(kind)
        ? {sources:lock[kind],referenceSha256:studies[kind][3],passes:2}
        : lock[sourceMethod(kind)]), wallSeconds };
    return { ...spec, label, pin: fingerprint(spec) };
  });
}

export function checkSource(kind) {
  if (!Object.hasOwn(definitions, kind)) throw Error('Unknown method.');
  for (const [filename, digest] of Object.entries(lock[sourceMethod(kind)])) {
    const source = readFileSync(new URL('../scripts/' + filename, import.meta.url));
    if (createHash('sha256').update(source).digest('hex') !== digest) throw Error('Installed worker does not match the reviewed source lock.');
  }
}

export function exactReport(kind, report) {
  return Object.hasOwn(definitions, kind) && fingerprint(report) === fingerprint(definitions[kind][1]);
}
