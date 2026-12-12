// Local-only provenance. Exact serialized input is hashed; private data is not
// retained in the workspace. Result digest authenticates the stored summary,
// not an omitted full result or the identity of the author.
import { sha256, METHOD_VERSION } from '../../lib/science.mjs';

export async function createRun(tool, input, result, { fingerprintOnly = false, methodVersion = METHOD_VERSION, summary = null, modelCard, resultData } = {}) {
  const inputJSON = JSON.stringify(input), resultJSON = JSON.stringify(result);
  if (inputJSON === undefined || resultJSON === undefined) throw Error('Provenance requires serializable inputs and results.');
  const [inputSha256, resultSha256, fullResultSha256] = await Promise.all([sha256(inputJSON), sha256(resultJSON), resultData === undefined ? null : sha256(JSON.stringify(resultData))]);
  const omitted = fingerprintOnly || new TextEncoder().encode(inputJSON).length >= 200000;
  return {
    id: crypto.randomUUID(), at: new Date().toISOString(), tool, methodVersion,
    provenanceSchema: 'cerebro-provenance-v2', fingerprintEncoding: 'JSON.stringify UTF-8 SHA-256',
    inputSha256, resultSha256, ...(fullResultSha256 ? {fullResultSha256} : {}),
    input: omitted ? { omitted: fingerprintOnly ? 'Raw data retained in memory only.' : 'Input larger than 200 kB; fingerprint retained.', ...(summary ? { summary } : {}) } : JSON.parse(inputJSON),
    result: JSON.parse(resultJSON),
    ...(modelCard === undefined ? {} : { modelCard: structuredClone(modelCard) }),
  };
}
