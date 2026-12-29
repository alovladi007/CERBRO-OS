// These are fixed aggregate publication formats, never a private file or a trained model.
import {evidence as transfer} from './eeg-transfer-evidence.mjs';
import {evidence as cho} from './cho-evidence.mjs';
import {comparison} from './encoder-comparison.mjs';
import {sha256} from './science.mjs';

const check=ok=>{if(!ok) throw Error('Reference publication check failed.');};
const encode=data=>JSON.stringify(data,null,2)+'\n';

export async function recoverReferences(sources={transfer,cho},runs=comparison.runs) {
  const {files,license,doi,licenseUrl,...calculation}=sources.transfer;
  check(files===345 && license==='ODC-By 1.0 and CC BY-ND 4.0' &&
    doi==='10.13026/C28G6P' && licenseUrl==='https://bnci-horizon-2020.eu/database/data-sets');
  check(sources.cho.gain===32 && sources.cho.signFlipP===.00001);
  const workbench={transfer:encode(sources.transfer),cho:encode(sources.cho)};
  // Only these two number spellings differ between the two published Cho representations.
  const main={transfer:encode(calculation),cho:workbench.cho
    .replace('\n  "gain": 32,','\n  "gain": 32.0,')
    .replace('\n  "signFlipP": 0.00001,','\n  "signFlipP": 1e-05,')};
  check(encode(JSON.parse(main.cho))===workbench.cho);
  const output=[];
  for (const [publication,docs] of Object.entries({workbench,main})) {
    for (const [study,text] of Object.entries(docs)) {
      const digest=await sha256(text);
      check(digest===runs[publication].referenceSha256[study]);
      output.push(Object.freeze({publication,study,text,digest,bytes:new TextEncoder().encode(text).length}));
    }
  }
  return Object.freeze(output);
}
