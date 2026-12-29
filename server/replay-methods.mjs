// The browser only chooses a published method. No client-provided commands,
// paths, source files, project contents or credentials enter the worker.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
const definitions = {
  'neonatal-agreement': ['Neonatal observer agreement', neonatalAgreement, fingerprint(neonatalAgreement.files), 600, 'three-observers-v4'],
  'chb-annotations': ['CHB-MIT annotation counts', CHB_ANNOTATIONS, CHB_ANNOTATIONS.manifestSha256, 300],
  'eeg-integrity': ['EEGMMIDB imagery quality and routing', EEG, EEG.source.indexSha256, 7200],
  'eeg-archive': ['EEGMMIDB all runs and routing', archive, archive.source.indexSha256, 7200]
};

export function getMethods(list) {
  if (list == null || list === '') return [];
  const keys = list.split(',');
  if (new Set(keys).size !== keys.length || keys.some(k => !Object.hasOwn(definitions, k))) throw Error('Unknown or repeated REPLAY_METHODS entry.');
  return keys.map(kind => {
    const [label, expected, manifest, wallSeconds, scope=expected.scope] = definitions[kind];
    const spec = { kind, scope, manifest, expected: fingerprint(expected),
      code: fingerprint(lock[sourceMethod(kind)]), wallSeconds };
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
