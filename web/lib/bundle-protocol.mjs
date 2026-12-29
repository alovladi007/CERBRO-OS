// Compare *numbered text* only. A calculation assessment uses another
// message and separately covers the entire bundle and its ordered runs.
import {verifyProjectBundle} from './project-bundle.mjs';
import {checkProtocolDecision,reviewDigest} from './signed-review.mjs';
import {readSignoff} from './protocol-signoff.mjs';
import {protocolOf} from './review-project.mjs';
import {fieldsFor} from './protocol-fields.mjs';

export async function compareBundleProtocol(input,expected,bytes,{author,reviewer}={}) {
  if (typeof expected!=='string' || !/^[a-f0-9]{64}$/.test(expected))
    throw Error('Supply a separately confirmed bundle SHA-256.');
  // Snapshot both inputs before yielding, even if a caller reuses the arrays.
  const signed = readSignoff(bytes);
  const bundle = await verifyProjectBundle(input,expected);
  const decision = await checkProtocolDecision(signed,{author,reviewer});
  const {protocol} = bundle.payload;
  const fields = fieldsFor(protocol);
  const allowed = new Set(['version','template',...fields.map(([key])=>key)]);
  if (!Object.keys(protocol).every(key=>allowed.has(key)))
    throw Error('The bundle contains a protocol section this release cannot compare.');
  // The flat bundle omits empty fields. Restore those fields in the exact
  // signed order. Never reformat the signed text to manufacture a match.
  const projection = protocolOf(protocol,fields);
  const textSha256 = await reviewDigest(projection);
  const matches = textSha256===decision.protocolSha256;
  const comparison = {matches,bundleSha256:bundle.sha256,version:protocol.version,
    signedVersion:decision.protocol.version,textSha256,signedTextSha256:decision.protocolSha256};
  if (!matches) return comparison;
  // Do not put the protocol itself, key material or request into the result.
  return {...comparison,verdict:decision.verdict,reason:decision.reason,
    decidedAt:decision.decidedAt,requestSha256:decision.requestSha256};
}
