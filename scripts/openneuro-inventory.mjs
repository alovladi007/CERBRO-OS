// Offline, metadata-only snapshot inventory. Never checks out or downloads annex payloads.
// Run only in a private operator process against a reviewed public snapshot clone.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkOpenNeuroReview } from '../web/lib/research-governance.mjs';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export function inventoryOpenNeuro(repoDir, review, opts = {}) {
  const pin = checkOpenNeuroReview(review,opts); // no git inspection before review passes
  const dir = realpathSync(repoDir);
  const git = (...args) => {
    try {
      // No shell, no checkout, no repository-supplied external diff/filter, no remote fetch.
      const env = {...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_OPTIONAL_LOCKS:'0',GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'};
      for(const key of ['GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_CONFIG','GIT_CONFIG_COUNT','GIT_CONFIG_PARAMETERS']) delete env[key];
      return execFileSync('git',['-c','protocol.allow=never','-C',dir,...args],{encoding:'buffer',maxBuffer:32*1024*1024,timeout:30000,env,stdio:['ignore','pipe','pipe']});
    } catch { throw Error('Could not inspect the local snapshot. Verify the repository, published tag and local object availability.'); }
  };
  const actual = git('rev-parse','--verify',`refs/tags/${pin.version}^{commit}`).toString('utf8').trim();
  if (actual !== pin.commit) throw Error('Local snapshot tag does not match the reviewed commit.');
  // Read the actual committed bytes, not the mutable checkout or any symlink target.
  const descriptionType = git('ls-tree',actual,'dataset_description.json').toString('utf8');
  if (!/^100644 blob [a-f0-9]+\tdataset_description\.json\n$/.test(descriptionType)) throw Error('Snapshot lacks a regular BIDS dataset_description.json.');
  const descriptionBytes = git('show',actual+':dataset_description.json');
  if(descriptionBytes.length>1024*1024) throw Error('Dataset description exceeds metadata limit.');
  let d;
  try { d=JSON.parse(descriptionBytes.toString('utf8')); } catch { throw Error('Invalid dataset_description.json'); }
  if (typeof d.Name!=='string' || !d.Name.trim() || d.Name.length>300 || !/^\d+\.\d+\.\d+$/.test(d.BIDSVersion || '') ||
      !['CC0','CC0-1.0'].includes(d.License) || (d.DatasetType && d.DatasetType!=='raw'))
    throw Error('Expected a raw BIDS dataset description with explicit CC0 and BIDS version. Escalate exceptions to a reviewer.');
  const tree = git('ls-tree','-r','-z','--full-tree',actual);
  const entries=tree.toString('utf8').split('\0').filter(Boolean);
  if(entries.length>500000) throw Error('Snapshot file inventory exceeds pilot limit.');
  const subjects=new Set(),sessions=new Set(), modalities=Object.create(null);
  for(const entry of entries) {
    const match=/^(100644|100755|120000) blob [a-f0-9]{40}\t([\s\S]+)$/.exec(entry);
    if(!match) throw Error('Unsupported tree entry; submodules are not permitted.');
    const parts=match[2].split('/');
    if(parts[0].startsWith('sub-') && /^sub-[A-Za-z0-9]+$/.test(parts[0])) {
      subjects.add(parts[0]);
      const off=/^ses-[A-Za-z0-9]+$/.test(parts[1])?2:1;
      if(off===2)sessions.add(parts[0]+'/'+parts[1]);
      if(['anat','func','dwi','fmap','eeg','meg','ieeg','pet','beh','perf','nirs'].includes(parts[off]))
        modalities[parts[off]]=(modalities[parts[off]]||0)+1;
    }
  }
  return { schema:'cerebro-openneuro-inventory-v1', dataset:{repository:'openneuro',accession:pin.accession,version:pin.version,commit:actual,sourceUrl:pin.sourceUrl,license:'CC0-1.0',bidsVersion:d.BIDSVersion}, review:pin.review,
    summary:{trackedEntries:entries.length,subjectDirectories:subjects.size,explicitSessionDirectories:sessions.size,modalityFileCounts:modalities},
    integrity:{descriptionSha256:sha(descriptionBytes),gitTreeListingSha256:sha(tree)},
    limitations:['Metadata inventory only, not BIDS validation or payload verification.','Counts are tracked files/directories, not patient counts.','Operator attestation is not independent license or privacy approval.'] };
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [repo,reviewFile,...rest]=process.argv.slice(2);
    if(!repo||!reviewFile||rest.length||statSync(reviewFile).size>32768)throw Error('Usage: npm run openneuro:inventory -- LOCAL_GIT_CLONE REVIEW.json');
    const review=JSON.parse(readFileSync(reviewFile,'utf8'));
    console.log(JSON.stringify(inventoryOpenNeuro(repo,review,{plane:process.env.CEREBRO_DEPLOYMENT_PLANE || 'commercial'}),null,2));
  }catch(e){console.error('Inventory refused: '+(e.code?'operator input could not be read':e.message));process.exitCode=1;}
}
