import { replayRecording } from './recording-replay.mjs';

const schema = 'cerebro-replay-v1';

export async function createEvidence(input) {
  const result = replayRecording(input);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input)));
  const inputSHA256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return { schema, inputSHA256, input, result };
}

// Compare JSON objects independently of property order. Array order is significant.
function sameValue(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' ||
      Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

export async function verifyEvidence(saved) {
  if (saved?.schema !== schema) throw Error('Unsupported replay evidence version.');
  const current = await createEvidence(saved.input);
  if (current.inputSHA256 !== saved.inputSHA256) throw Error('Saved input fingerprint does not match.');
  if (!sameValue(current.result, saved.result)) throw Error('Recorded result differs from the reproduced comparison.');
  return current;
}
