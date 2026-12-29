import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {ivygapAgreement} from '../web/lib/ivygap-agreement-evidence.mjs';
import {ivygapConsistencyText} from '../web/lib/ivygap-consistency-evidence.mjs';
import {consistencyDigest,consistencyLinks,countingExample,reconcileConsistency,
  verifiedConsistency} from '../web/lib/ivygap-consistency.mjs';
import {countingPanels,enableConsistency} from '../web/app/js/views/ivygap-consistency.mjs';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const hash=data=>createHash('sha256').update(data).digest('hex');
const bytes=read('docs/IVYGAP-CONSISTENCY-RESULTS.json');
const receipt=JSON.parse(bytes);

test('exact published bytes preserve all original decisions, attribution and operator pins',async()=>{
  const {report,raw}=await verifiedConsistency(ivygapAgreement);
  assert.deepEqual(report,receipt);
  assert.equal(raw,bytes.toString());
  assert.equal(raw,ivygapConsistencyText);
  assert.equal(hash(bytes),consistencyDigest);
  assert.equal(hash(read('scripts/ivygap_consistency.py')),report.codeSha256);
  for(const [file,digest] of Object.entries(report.supportingSha256)) {
    const folder=file.endsWith('.py')?'scripts':file.endsWith('.mjs')?'web/lib':'docs';
    assert.equal(hash(read(folder+'/'+file)),digest,file);
  }
  assert.equal(report.prior.wholeTumor,'withheld');
  assert.equal(report.prior.failedIdentities,29);
  assert.equal(report.prior.pairedContrast,'withheld');
  assert.equal(report.license,'CC BY 3.0');
  assert.equal(report.doi,'10.7937/9j41-7d44');
  assert.equal(report.source,ivygapAgreement.source);
  assert.ok(consistencyLinks.plan.includes(report.protocol+'/docs/IVYGAP-CONSISTENCY-PLAN.md'));
  for(const url of Object.values(consistencyLinks))
    assert.match(url,/^https:\/\/github\.com\/alovladi007\/CERBRO-OS\/blob\/[a-f0-9]{40}\//);
  assert.doesNotMatch(raw,/SubjectID|patientId|\.csv|\.zip|\.nii|\.dcm|\/workspace\/|participantRows/);
  assert.throws(()=>report.results.primary.counts.pooledOnly--,TypeError);
});

test('the three comparisons reuse the same eligible people with a single zero-Dice exclusion',()=>{
  const {coverage:c,results:{excluded,primary:p,specificity:s}}=receipt;
  assert.equal(c.paired+c.unpaired,c.people);
  assert.equal(c.table+c.absent,c.paired);
  assert.equal(c.table-excluded.zeroDice,p.support);
  assert.deepEqual(excluded,{missing:0,nonpositive:0,zeroDice:1});
  assert.equal(p.support,28);
  assert.equal(s.missing,0);
  assert.deepEqual(s.matchedPrimary,p);
  assert.deepEqual(s.constrained,p);
  assert.equal(p.reachingAdditions,28);
  assert.deepEqual(p.counts,{binaryOnly:0,both:0,hierarchyFailure:0,localFailure:0,neither:0,pooledOnly:28});
  assert.ok(reconcileConsistency(receipt,ivygapAgreement));
});

test('label, support, protocol, source, field search and withheld estimate drift fail closed',async()=>{
  for(const mutate of [
    a=>a.protocol=a.prior.protocol,a=>a.codeSha256='a'.repeat(64),a=>a.source='new',a=>a.runtime.numericalThreads++,
    a=>a.checks.maximumDomain--,a=>a.digests.table='other',a=>a.prior.wholeTumor='restored',
    a=>a.prior.pairedContrast='available',a=>a.prior.failedIdentities--,a=>a.prior.aggregateReproduced=false,
    a=>a.coverage.paired++,a=>a.results.participantRows=[],a=>a.results.excluded.zeroDice++,
    a=>a.results.primary.support--,a=>a.results.primary.reachingAdditions--,a=>a.results.primary.dice=.5,
    a=>a.results.primary.counts.hierarchyFailure=-1,a=>a.results.primary.counts.pooledOnly--,
    a=>{a.results.primary.counts.binaryOnly++;a.results.primary.counts.pooledOnly--;},
    a=>a.results.specificity.missing++,a=>a.results.specificity.matchedPrimary.support--,
    a=>a.results.specificity.constrained.counts.localFailure++,a=>a.results.specificity.constrained.status='missing'
  ]) {
    const copy=structuredClone(receipt);
    mutate(copy);
    assert.throws(()=>reconcileConsistency(copy,ivygapAgreement),/Invalid IvyGAP/,String(mutate));
  }
  const old=structuredClone(ivygapAgreement);
  old.regions.WT.means={};
  await assert.rejects(verifiedConsistency(old));
  for(const raw of [null,ivygapConsistencyText.trimEnd(),JSON.stringify(receipt),ivygapConsistencyText.replace('assumptions','changed')])
    await assert.rejects(verifiedConsistency(ivygapAgreement,raw));
});

test('generated disagreement and perfect agreement controls distinguish tissue labels from tumor presence',()=>{
  for(const rule of ['pooled','binary']) for(const example of ['disagree','agree']) {
    const {a,b,included,matched,tumor}=countingExample(rule,example);
    assert.equal(a.length,example==='agree'?8:9);
    assert.equal(b.length,a.length);
    assert.equal(matched,rule==='binary'&&example==='disagree'?7:6);
    assert.equal(tumor,example==='agree'?6:7);
    assert.deepEqual(included.slice(-2),[false,false]);
    assert.deepEqual(included.slice(0,6),Array(6).fill(true));
    if(example==='disagree') {
      assert.deepEqual([a[6],b[6]],['ET','NET']);
      assert.equal(included[6],rule==='binary');
    }
    const panels=countingPanels(receipt,rule,example);
    assert.ok(panels.result.includes((rule==='pooled'?28:0)+' of 28 eligible rows'));
    assert.ok(panels.demo.includes('Generated example · '+matched+' of '+tumor));
    assert.match(panels.demo,/svg aria-hidden="true"/);
    assert.match(panels.status,/Generated example/);
    assert.doesNotMatch(panels.result,/\d+\.\d+|%/);
  }
  for(const invalid of [null,undefined,'','constructor','pooled ',['binary'],{},1]) {
    assert.throws(()=>countingExample(invalid,'agree'));
    assert.throws(()=>countingExample('pooled',invalid));
  }
});

test('changing an illustration cannot change observed counts, eligibility, export or earlier release',async()=>{
  const nodes=new Map();
  const panel={querySelector(id){
    if(!nodes.has(id)) nodes.set(id,{value:id==='#ia-count-rule'?'pooled':'disagree'});
    return nodes.get(id);
  }};
  await enableConsistency(panel,ivygapAgreement);
  assert.match(panel.innerHTML,/All 29 earlier failures stand/);
  assert.match(panel.innerHTML,/28 of 28 eligible rows/);
  assert.match(panel.innerHTML,/specificity for every region/);
  assert.ok(panel.innerHTML.includes(consistencyDigest));
  assert.ok(Object.values(consistencyLinks).every(url=>panel.innerHTML.includes(url)));
  assert.equal(typeof nodes.get('#ia-audit-export').onclick,'function');
  const initial=nodes.get('#ia-audit-result').innerHTML;
  const sample=nodes.get('#ia-example'),rule=nodes.get('#ia-count-rule');
  sample.value='agree';
  sample.onchange();
  assert.equal(nodes.get('#ia-audit-result').innerHTML,initial);
  assert.match(nodes.get('#ia-demo').innerHTML,/6 of 6/);
  rule.value='binary';
  rule.onchange();
  assert.match(nodes.get('#ia-audit-result').innerHTML,/0 of 28/);
  sample.value='disagree';
  sample.onchange();
  assert.match(nodes.get('#ia-audit-status').textContent,/7 of 7/);
  assert.equal(ivygapAgreement.regions.WT.status,'withheld');
  assert.equal(hash(ivygapConsistencyText),consistencyDigest);
});

test('a failed prior release blocks just the follow-up controls',async()=>{
  const old=structuredClone(ivygapAgreement);
  old.regions.WT.counts.failed=0;
  const panel={};
  await enableConsistency(panel,old);
  assert.match(panel.innerHTML,/verification failed/);
  assert.doesNotMatch(panel.innerHTML,/ia-audit-export|ia-example|ia-count-rule/);
});
