// Generated tests only. No patient or licensed cohort material is included.
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
export function testMask(index, prediction, options = {}) {
  const bytes = Buffer.alloc(352 + 64);
  bytes.writeInt32LE(348,0);
  [3,4,4,4,1,1,1,1].forEach((d,i) => bytes.writeInt16LE(d,40+2*i));
  bytes.writeInt16LE(2,70);
  bytes.writeInt16LE(8,72);
  for (let i=0; i<8; i++) bytes.writeFloatLE(1,76+4*i);
  bytes.writeFloatLE(352,108);
  bytes.writeFloatLE(1,112);
  bytes[123] = 2;
  bytes.writeInt16LE(1,254);
  for (let i=0; i<3; i++) bytes.writeFloatLE(1,280+16*i+4*i);
  bytes.writeFloatLE(options.shift ?? 0,292);
  bytes.write('n+1\0',344,'ascii');
  // Different synthetic header text distinguishes independent but equal empty masks.
  bytes.write('fixture-' + index + '-' + Number(prediction),148,'ascii');
  if (!options.empty) {
    for (const j of prediction ? [0,1,4] : [0,1,2,3]) bytes[352+(j+index)%64] = 1;
  }
  return bytes;
}

export function oncologyFixture(n=20) {
  const manifest = {
    schema:'cerebro-oncology-link-v1', origin:'diagnosis', landmarkDay:30, horizonDays:90,
    marker:'IDH', protocolSha256:hash('test-only'), development:['training01'],
    outcomes:[], molecular:[], scans:[],
  };
  const files=[];
  for (let i=0; i<n; i++) {
    const person='p'+i, scan='s'+i;
    manifest.outcomes.push({person, entryDay:0, lastDay:i%10 < 4 ? 60 : 150, event:i%10 < 2 ? 1 : 0});
    manifest.molecular.push({person, availableDay:15, status:i<Math.ceil(n/2)?'positive':'negative'});
    const reference=testMask(i,false), prediction=testMask(i,true);
    manifest.scans.push({person,scan,scanDay:6,readyDay:20,referenceSha256:hash(reference),predictionSha256:hash(prediction)});
    files.push({name:scan+'-reference.nii',bytes:reference},{name:scan+'-prediction.nii',bytes:prediction});
  }
  return {manifest,files};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv[2]) throw Error('Choose a temporary test directory outside the repository.');
  const folder = process.argv[2], {manifest,files} = oncologyFixture();
  mkdirSync(folder,{recursive:true,mode:0o700});
  writeFileSync(join(folder,'manifest.json'),JSON.stringify(manifest),{flag:'wx',mode:0o600});
  for (const f of files) writeFileSync(join(folder,f.name),f.bytes,{flag:'wx',mode:0o600});
}
