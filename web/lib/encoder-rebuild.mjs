// Compare the reviewed canonical bytes first. Then apply the independent
// receipt inspector used for local uploads. The older snapshots stay separate.
import { developmentText, sourceText } from './encoder-completed-evidence.mjs';
import { inspectCohorts } from './encoder-cohort.mjs';
import { decodeEncoder } from './encoder-report.mjs';
import { sha256 } from './science.mjs';

export { developmentText, sourceText };
export const developmentDigest = '7472a20712f127c23413b4702cb4a7b2b0472a7e13b4a125d35a009fed69b646';
export const sourceDigest = 'b6f480b7cdb068decef5c45bc14ff04d3f87753813eeb6f3d4ccc7040bcd933c';

function frozen(value) {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) frozen(item);
    Object.freeze(value);
  }
  return value;
}

async function canonical(text, pin) {
  if (typeof text !== 'string' || !text.endsWith('\n') || text.length > 32768 ||
      await sha256(text) !== pin) throw new Error('The stored EEG report differs from the reviewed bytes.');
  const bytes = new TextEncoder().encode(text);
  const parsed = decodeEncoder(bytes);
  if (parsed.text !== text) throw new Error('Unexpected report encoding.');
  return {value:parsed.data, file:new Blob([bytes], {type:'application/json'})};
}

export async function checkedRebuild(first=developmentText, second=sourceText) {
  const development = await canonical(first, developmentDigest);
  const source = await canonical(second, sourceDigest);
  const inspection = await inspectCohorts(development.file, [source.file]);
  if (inspection.development.sha256 !== developmentDigest ||
      inspection.studies.source?.sha256 !== sourceDigest ||
      inspection.missing.join(',') !== 'graz,cho' ||
      Object.keys(inspection.studies).join(',') !== 'source') throw new Error('Unexpected EEG cohort coverage.');
  return frozen({development:development.value, source:source.value, developmentDigest, sourceDigest, inspection});
}
