// The sync boundary deliberately excludes analysis runs, uploaded data and account/source settings.
export const SYNC_SCHEMA = 'cerebro-project-sync-v1';
export const SYNC_FIELDS = ['name', 'createdAt', 'updatedAt', 'papers', 'protocols', 'searches', 'screening', 'identified', 'notes'];
const object = v => v && typeof v === 'object' && !Array.isArray(v);
function clean(value, depth = 0) {
  if (depth > 15) throw Error('Project nesting is too deep.');
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return value.map(v => clean(v, depth + 1));
  if (object(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(k)) throw Error('Invalid project key.');
      if (v !== undefined) out[k] = clean(v, depth + 1);
    }
    return out;
  }
  throw Error('Project contains unsupported data.');
}
export function projectForSync(project) {
  if (!object(project) || typeof project.name !== 'string' || !project.name.trim() || project.name.length > 160) throw Error('Project name must be 1–160 characters.');
  const out = { schema: SYNC_SCHEMA };
  for (const key of SYNC_FIELDS) if (project[key] !== undefined) out[key] = clean(project[key]);
  for (const key of ['papers', 'protocols', 'searches']) if (!Array.isArray(out[key]) || out[key].length > 10000) throw Error(`Invalid ${key} list.`);
  for (const key of ['screening', 'identified']) if (!object(out[key])) throw Error(`Invalid ${key} object.`);
  if (typeof out.notes !== 'string' || out.notes.length > 200000) throw Error('Invalid project notes.');
  for (const p of out.papers) {
    if (!object(p) || typeof p.key !== 'string' || typeof p.title !== 'string' || typeof p.url !== 'string' || !/^https:\/\//i.test(p.url)) throw Error('Invalid publication.');
  }
  for (const p of out.protocols) if (!object(p) || typeof p.id !== 'string' || typeof p.title !== 'string') throw Error('Invalid protocol.');
  if (new TextEncoder().encode(JSON.stringify(out)).length > 2 * 1024 * 1024) throw Error('Project exceeds the 2 MB sync limit.');
  return out;
}
export async function projectFingerprint(project) {
  // updatedAt can change when local-only analyses run; it should not make a project dirty.
  const data = projectForSync(project); delete data.updatedAt;
  const canonical = v => Array.isArray(v) ? v.map(canonical) : object(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(canonical(data))));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
