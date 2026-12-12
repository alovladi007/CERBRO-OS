import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {openNeuroCandidate,checkOpenNeuroReview,REPOSITORIES,transferDecision} from '../web/lib/research-governance.mjs';
import {inventoryOpenNeuro} from '../scripts/openneuro-inventory.mjs';
function review(commit='a'.repeat(40)){return {schema:'cerebro-openneuro-review-v1',repository:'openneuro',accession:'ds000001',version:'1.0.0',commit,sourceUrl:'https://openneuro.org/datasets/ds000001/versions/1.0.0',license:'CC0-1.0',publicSnapshot:true,privacyCleared:true,commercialUseCleared:true,restrictions:'none',purpose:'metadata-inventory',reviewer:'synthetic-reviewer',reviewedOn:'2026-01-01',expiresOn:'2026-12-31'};}
const opts={today:'2026-12-12'};
test('catalog is discovery only; OpenNeuro candidate cannot authorize a snapshot',()=>{
  assert.equal(REPOSITORIES.length,17);
  assert.equal(REPOSITORIES.find(r=>r.id==='bdsp').status,'restricted');
  const candidate=openNeuroCandidate('ds000001','1.0.0');
  assert.equal(candidate.status,'review-required');assert.throws(()=>checkOpenNeuroReview(candidate,opts));
  for(const a of ['../../data','ds1','https://other.example/ds000001'])assert.throws(()=>openNeuroCandidate(a,'1.0.0'));
  for(const v of ['draft','latest','1.0.0/../../data'])assert.throws(()=>openNeuroCandidate('ds000001',v));
});
test('review fails closed on expired, mismatched, unknown, restricted and non-public snapshots',()=>{
  assert.equal(checkOpenNeuroReview(review(),opts).status,'operator-attested-metadata-only');
  for(const change of [{repository:'bdsp'},{repository:'dandi'},{license:'CC-BY-NC'},{license:'Unknown'},{publicSnapshot:false},{privacyCleared:false},{commercialUseCleared:false},{restrictions:'noncommercial'},{purpose:'training'},{commit:'latest'},{sourceUrl:'https://bdsp.io/'},{expiresOn:'2026-06-01'},{reviewedOn:'2026-12-30'},{expiresOn:'2027-06-01'}])
    assert.throws(()=>checkOpenNeuroReview({...review(),...change},opts));
  assert.throws(()=>checkOpenNeuroReview(review(),{...opts,plane:'research'}));
});
test('all cross-plane and restricted artifacts denied even with claimed authorization',()=>{
  for(const sourcePlane of ['research','commercial'])for(const destinationPlane of ['research','commercial'])
    for(const classification of ['restricted','derived','unknown','trained-model'])assert.equal(transferDecision({sourcePlane,destinationPlane,classification,authorization:'approved'}).allowed,false);
  for(const classification of ['synthetic','public-reviewed'])assert.equal(transferDecision({sourcePlane:'research',destinationPlane:'commercial',classification,authorization:'metadata-only'}).allowed,false);
  assert.equal(transferDecision({sourcePlane:'commercial',destinationPlane:'commercial',classification:'synthetic'}).allowed,true);
  assert.equal(transferDecision({sourcePlane:'commercial',destinationPlane:'commercial',classification:'public-reviewed',authorization:'metadata-only'}).allowed,true);
});
test('offline BIDS inventory uses exact reviewed tagged commit, never mutable checkout or payload',()=>{
  const dir=mkdtempSync(join(tmpdir(),'cerebro-bids-'));
  try{
    const git=(...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
    git('init','-q');git('config','user.email','synthetic@example.invalid');git('config','user.name','Synthetic');
    writeFileSync(join(dir,'dataset_description.json'),JSON.stringify({Name:'Synthetic',BIDSVersion:'1.9.0',License:'CC0'}));
    mkdirSync(join(dir,'sub-test','ses-a','eeg'),{recursive:true});writeFileSync(join(dir,'sub-test','ses-a','eeg','synthetic_eeg.edf'),'not a real EEG file');
    mkdirSync(join(dir,'sub-other','anat'),{recursive:true});writeFileSync(join(dir,'sub-other','anat','synthetic_T1w.nii'),'not a real image');
    git('add','.');git('commit','-qm','Synthetic metadata fixture');git('tag','1.0.0');
    const commit=git('rev-parse','HEAD'),r=inventoryOpenNeuro(dir,review(commit),opts);
    assert.equal(r.summary.subjectDirectories,2);assert.equal(r.summary.explicitSessionDirectories,1);assert.equal(r.summary.modalityFileCounts.eeg,1);assert.equal(r.summary.modalityFileCounts.anat,1);
    assert.equal(r.integrity.descriptionSha256.length,64);assert.ok(!JSON.stringify(r).includes('sub-test'));
    assert.throws(()=>inventoryOpenNeuro(dir,review('f'.repeat(40)),opts),/tag does not match/);
    writeFileSync(join(dir,'dataset_description.json'),'bad mutable metadata');
    assert.deepEqual(inventoryOpenNeuro(dir,review(commit),opts),r);
    git('add','.');git('commit','-qm','Edited after snapshot');git('tag','1.0.1');
    assert.throws(()=>inventoryOpenNeuro(dir,{...review(git('rev-parse','HEAD')),version:'1.0.1',sourceUrl:'https://openneuro.org/datasets/ds000001/versions/1.0.1'},opts),/Invalid dataset_description/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
