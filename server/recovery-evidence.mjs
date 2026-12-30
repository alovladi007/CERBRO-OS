// Shared envelope for offline recovery evidence. Each storage mode pins its own
// schema, retained groups, excluded access grants and inventory reader.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

export const maxRows = 100_000;
export const maxReceipt = 16 * 1024 * 1024;
export const receiptDigest = bytes => createHash('sha256').update(bytes).digest('hex');
export const validDigest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
export const count = n => Number.isSafeInteger(n) && n >= 0;
export const requireCheck = ok => { if (!ok) throw Error('Recovery evidence could not be verified.'); };

function credentials({ key, evidenceKey }) {
  requireCheck(typeof key === 'string' && /^[0-9a-fA-F]{64}$/.test(key) &&
    validDigest(evidenceKey) && key.toLowerCase() !== evidenceKey);
}

export function recoveryEvidence({ schema, comparison, kinds, exclusions, inventory, file = false }) {
  const mac = (secret, ...data) => createHmac('sha256', Buffer.from(secret, 'hex'))
    .update(JSON.stringify([schema, ...data])).digest('hex');

  // Use separate keyed commitments per capture, storage mode, group and field.
  // The capture salt is reused only while checking that particular inventory.
  function scan(config, salt) {
    const add = (kind, entries, identity, content) => {
      const id = mac(config.evidenceKey, salt, kind, 'id', identity);
      requireCheck(!entries.has(id));
      entries.set(id, mac(config.evidenceKey, salt, kind, 'body', id, content));
    };
    return inventory(config, add, digest => mac(config.evidenceKey, salt, 'ciphertext', digest));
  }

  function validate(data) {
    requireCheck(data.schema === schema && validDigest(data.salt) &&
      isDeepStrictEqual(Object.keys(data.exposure), exclusions) && Object.values(data.exposure).every(count) &&
      !data.exposure.activeJobs && new Date(data.captured).toISOString() === data.captured &&
      isDeepStrictEqual(Object.keys(data.rows), kinds));
    if (file) requireCheck(validDigest(data.ciphertext));
    let total = 0;
    for (const key of kinds) {
      const entries = data.rows[key];
      requireCheck(Array.isArray(entries) && (total += entries.length) <= maxRows);
      const seen = new Set();
      let previous = '';
      for (const pair of entries) {
        requireCheck(Array.isArray(pair) && pair.length === 2 && pair.every(validDigest) &&
          (file ? !seen.has(pair[0]) : pair[0] > previous));
        if (file) seen.add(pair[0]);
        previous = pair[0];
      }
    }
  }

  async function captureInventory(config) {
    credentials(config);
    const salt = randomBytes(32).toString('hex');
    const captured = new Date().toISOString();
    const data = { schema, captured, salt, ...await scan(config, salt) };
    validate(data);
    const bytes = Buffer.from(JSON.stringify({ data, tag: mac(config.evidenceKey, 'document', data) }) + '\n');
    requireCheck(bytes.length <= maxReceipt);
    return { schema, bytes, digest: receiptDigest(bytes), captured, exposure: data.exposure,
      counts: Object.fromEntries(kinds.map(k => [k, data.rows[k].length])) };
  }

  function authenticateInventory(bytes, digest, evidenceKey) {
    requireCheck(validDigest(evidenceKey) && validDigest(digest) && Buffer.isBuffer(bytes) &&
      bytes.length <= maxReceipt && receiptDigest(bytes) === digest);
    const { data, tag } = JSON.parse(bytes.toString('utf8'));
    requireCheck(validDigest(tag) && timingSafeEqual(Buffer.from(tag, 'hex'),
      Buffer.from(mac(evidenceKey, 'document', data), 'hex')));
    validate(data);
    return data;
  }

  async function reconcileInventory(config, bytes, digest) {
    credentials(config);
    const expected = authenticateInventory(bytes, digest, config.evidenceKey);
    const start = performance.now();
    const candidate = await scan(config, expected.salt);
    let differences = 0;
    const groups = {}, reordered = [];
    for (const kind of kinds) {
      const wanted = new Map(expected.rows[kind]);
      let extra = 0, changed = 0, same = 0;
      for (const [id, body] of candidate.rows[kind]) {
        if (!wanted.has(id)) extra++;
        else if (wanted.get(id) === body) same++;
        else changed++;
        wanted.delete(id);
      }
      groups[kind] = { same, changed, missing: wanted.size, extra };
      differences += changed + wanted.size + extra;
      // Pilot arrays retain order (e.g. activity eviction and project lookup).
      // Check ordering separately when both sides carry exactly the same identities.
      if (file && !extra && !wanted.size &&
          candidate.rows[kind].some(([id], i) => id !== expected.rows[kind][i][0])) reordered.push(kind);
    }
    // A file restored by the isolated utility is always freshly encrypted.
    // An unmodified source copy cannot establish a recovery even without grants.
    const sameCiphertext = file && candidate.ciphertext === expected.ciphertext;
    const matches = !sameCiphertext && !differences && !reordered.length && Object.values(candidate.exposure).every(n => n === 0);
    return { schema: comparison, digest, captured: expected.captured,
      sourceExclusions: expected.exposure, restoredExposure: candidate.exposure, groups, differences,
      ...(file ? { reordered, sameCiphertext } : {}), matches, comparisonMillis: Math.round(performance.now() - start) };
  }
  return { captureInventory, authenticateInventory, reconcileInventory };
}
