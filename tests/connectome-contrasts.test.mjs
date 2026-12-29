import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CONNECTOME_CONTRASTS as data } from '../web/lib/connectome-contrasts-evidence.mjs';
import {
  atlases, scenarios, comparators, centers, contrastLinks, verifyContrasts,
  makeContrastReview, contrastCsv, contrastExport
} from '../web/lib/connectome-contrasts.mjs';
import { contrastPanels, renderContrasts } from '../web/app/js/views/connectome-contrasts.mjs';

const raw=path=>readFileSync(new URL('../'+path,import.meta.url));
const digest=path=>createHash('sha256').update(raw(path)).digest('hex');
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-12,actual+' vs '+expected);
const fraction=x=>(x>0?'+':'')+(x*100).toFixed(6).replace('-','−')+'%';

test('The original aggregate, both atlases and all dependency hashes match the preregistration',()=>{
  assert.equal(verifyContrasts(),true);
  assert.equal(digest('web/lib/connectome-contrasts-evidence.mjs'),
    'c16a8932ca6a410f4a27f7269bb5ef4b067e6132ed8546c832c8d66f11c0e628');
  assert.equal(data.protocolSha256,digest('docs/CONNECTOME-CONTRASTS-PLAN.md'));
  assert.equal(data.manifestSha256,digest('scripts/connectome.lock.json'));
  const manifest=JSON.parse(raw('scripts/connectome.lock.json'));
  for(const [name,archive] of Object.entries(data.files)) assert.deepEqual(archive,manifest[name]);
  for(const [name,sha] of Object.entries(data.codeSha256)) assert.equal(digest('scripts/'+name),sha);
  assert.ok(contrastLinks.plan.endsWith(data.protocolCommit+'/docs/CONNECTOME-CONTRASTS-PLAN.md'));
  assert.ok(contrastLinks.results.endsWith('5de656328aa165b03be45f8d3ed0283bbdac4359/docs/CONNECTOME-CONTRASTS-RESULTS.md'));
  assert.ok(contrastLinks.dataset.endsWith(data.doi));
  assert.match(raw('web/app/js/views/connectome.mjs').toString(),/id="fc-contrasts" href="#research-labs\/connectome-contrasts"/);
  for(const path of ['web/lib/connectome-contrasts.mjs','web/app/js/views/connectome-contrasts.mjs'])
    assert.doesNotMatch(raw(path).toString(),/connectome-evidence\.mjs|\bfetch\s*\(/);
});

test('Every selection reuses the correct people, acquisition counts, held center and processing',()=>{
  let visits=0,primary=0;
  for(const atlas of Object.keys(atlases)) for(const scenario of Object.keys(scenarios))
    for(const comparator of Object.keys(comparators)) for(const center of Object.keys(centers)) {
      const selection={atlas,scenario,comparator,center};
      const r=makeContrastReview(selection);
      assert.deepEqual(r.selection,selection);
      assert.equal(r.primary,atlas==='desikan' && scenario==='adjusted' && comparator==='zero');
      assert.equal(r.primaryPass,false);
      visits++;
      if(r.primary) primary++;
      const source=data.results[atlas][scenario];
      const counts=r.rows.reduce(([n,s,p],row)=>{
        assert.equal(row.personPairs,row.people*(row.people-1)/2);
        near(row.selectedGain,1-row.mse/row[comparator+'Mse']);
        assert.equal(row.slope,source.centers[row.key].slope);
        return [n+row.people,s+row.sessions,p+row.personPairs];
      },[0,0,0]);
      assert.deepEqual(counts,[72,scenario==='firstSession'?72:121,691]);
      assert.equal(r.trainingPeople,72-data.coverage.centers[center].people);
      assert.equal(r.selected.key,center);
      assert.equal(r.selected.name,centers[center]);
      const ratio=1-r.rows.reduce((a,b)=>a+b.mse,0)/r.rows.reduce((a,b)=>a+b.referenceMse,0);
      near(r.pooled.selectedGain,ratio);
      assert.deepEqual(r.ci,scenario==='adjusted' ?
        source.pooled[comparator==='zero'?'gain95':'gainVsMismatch95'] : null);
      const body=contrastPanels(r);
      assert.ok(body.summary.includes(fraction(r.pooled.selectedGain)));
      assert.ok(body.detail.includes(r.selected.mse.toFixed(9)));
      assert.ok(body.summary.includes(scenario==='firstSession'?'72 sessions':'121 sessions'));
      assert.ok(body.centers.includes('data-center="'+center+'" aria-current="true"'));
      assert.equal((body.centers.match(/<svg /g)||[]).length,4);
      assert.equal(body.summary.includes('Point estimate only'),scenario!=='adjusted');
      assert.equal(body.table.includes('Kernel MSE'),scenario==='adjusted');
      assert.equal((body.table.match(/<tr>/g)||[]).length,6);
      assert.doesNotMatch(Object.values(body).join(''),/undefined|NaN|Infinity|−0\.000000%/);
    }
  assert.equal(visits,48);
  assert.equal(primary,4);
});

test('The small signs, conditional intervals, shuffle counts and repeated sessions remain visible',()=>{
  const a=contrastPanels(makeContrastReview());
  assert.match(a.summary,/−0\.003273%/);
  assert.match(a.summary,/−0\.015862% to \+0\.001641%/);
  assert.match(a.summary,/1 of 4/);
  assert.match(a.summary,/−1\.862403%/);
  assert.match(a.within,/26 people contributed 75 sessions and 72 session pairs/);
  assert.match(a.within,/−0\.001884%/);
  assert.match(a.within,/−0\.026104% to \+0\.017918%/);
  assert.match(a.identity,/11,583 of 19,999/);
  assert.match(a.identity,/0\.5792/);
  const mismatch=contrastPanels(makeContrastReview({comparator:'mismatch'}));
  assert.match(mismatch.summary,/−0\.002420%/);
  assert.match(mismatch.summary,/Both target people are excluded/);
  const alternate=contrastPanels(makeContrastReview({atlas:'destrieux',scenario:'firstSession'}));
  assert.match(alternate.summary,/−0\.001078%/);
  assert.match(alternate.within,/\+0\.000051%/);
  assert.match(alternate.within,/\+0\.000106%/);
  assert.match(alternate.within,/Adjusted, all sessions/);
  assert.equal(alternate.identity,a.identity);
});

test('Within-center moments recovered from aggregate losses reproduce all 24 train-only slopes',()=>{
  let count=0;
  for(const study of Object.values(data.results)) for(const mode of Object.keys(scenarios)) {
    const sites=Object.values(study[mode].centers);
    for(const held of sites) {
      let normalEquation=0;
      for(const site of sites) if(site!==held){
        const b=site.slope;
        const c=(site.mismatchMse-site.mse)/(2*b);
        const a=(site.mismatchMse-site.zeroMse)/(b*b);
        normalEquation+=c-held.slope*a;
      }
      near(normalEquation,0);
      count++;
    }
  }
  assert.equal(count,24);
});

test('Malformed denominators, mismatched folds, bogus controls and invalid intervals fail closed',()=>{
  for(const alter of [
    x=>x.protocolCommit='changed', x=>x.files['atlas_labels.zip'].bytes--,
    x=>x.files['eeg-fmri_connectomes_destrieux.zip'].sha256='f'.repeat(64),
    x=>x.coverage.centers['64Ch3T'].sessionPairs++,x=>x.coverage.totals.personPairs--,
    x=>x.bootstrap.draws--,x=>x.results.desikan.edges++,
    x=>x.results.desikan.adjusted.identityCheck.extreme++,
    x=>x.results.desikan.adjusted.identityCheck.gain95=[.01,-.01],
    x=>x.results.desikan.adjusted.centers['64Ch3T'].slope*=-1,
    x=>x.results.desikan.adjusted.centers['64Ch7T'].kernelGain=0,
    x=>x.results.destrieux.adjusted.pooled.gain95=[0,Infinity],
    x=>x.results.destrieux.firstSession.pooled.gain95=[0,1],
    x=>x.results.destrieux.raw.centers['256Ch3T'].mismatchMse=0,
    x=>x.results.destrieux.withinPerson.gainVsSwap+=1e-4,
    x=>x.results.desikan.withinPerson.mse=NaN,
    x=>x.results.desikan.withinPerson.swapMse=-1,
    x=>x.results.desikan.raw.pooled.zeroMse*=2,
    x=>{const row=x.results.destrieux.adjusted.pooled;row.mse*=1.00001;
      row.gain=1-row.mse/row.zeroMse;row.gainVsMismatch=1-row.mse/row.mismatchMse;}
  ]) {
    const copy=structuredClone(data);
    alter(copy);
    assert.throws(()=>verifyContrasts(copy));
  }
  for(const key of ['center','scenario','atlas','comparator']) for(const value of
    ['constructor','__proto__',null,['desikan'],'=1+1','<img src=x>']) {
    for(const fn of [makeContrastReview,contrastExport,contrastCsv])
      assert.throws(()=>fn({[key]:value}),/Inconsistent/);
  }
});

test('JSON is a complete portable review and CSV contains two controls with explicit empty cells',()=>{
  const selection={atlas:'destrieux',scenario:'firstSession',center:'64Ch7T',comparator:'mismatch'};
  const record=contrastExport(selection);
  assert.deepEqual(record.selection,selection);
  assert.deepEqual(record.report,data);
  assert.deepEqual(JSON.parse(JSON.stringify(record)).report,data);
  assert.match(record.method,/Alpha imaginary coherency/);
  assert.match(record.controls,/exclude both/);
  assert.match(record.uncertainty,/refitted/);
  record.report.results.desikan.adjusted.pooled.gain=1;
  assert.ok(makeContrastReview().pooled.gain<0);
  for(const choice of [selection,{}]){
    const [headers,...rows]=contrastCsv(choice).trim().split('\r\n').map(s=>s.split(','));
    assert.equal(rows.length,5);
    assert.ok(rows.every(row=>row.length===headers.length));
    const cells=rows.map(row=>Object.fromEntries(headers.map((h,i)=>[h,row[i]])));
    assert.equal(cells[4].center,'equal_centers');
    assert.equal(cells[4].slope,'');
    assert.equal(cells[4].person_pairs,'691');
    assert.equal(cells[4].sessions_used,choice.scenario?'72':'121');
    assert.ok(cells.slice(0,4).every(r=>r.gain_vs_zero_p025===''));
    assert.equal(cells[4].gain_vs_zero_p025==='',!!choice.scenario);
    assert.equal(cells[4].kernel_mse==='',!!choice.scenario);
    assert.ok(cells.every(r=>r.protocol_commit===data.protocolCommit));
    for(const row of cells){
      near(+row.gain_vs_zero,1-row.matched_mse/row.zero_mse);
      near(+row.gain_vs_mismatch,1-row.matched_mse/row.mismatch_mse);
    }
  }
});

test('View disables both exports on invalid selection, restores controls and preserves navigation',()=>{
  const nodes=new Map();
  function node(id) {
    if(!nodes.has(id)) nodes.set(id,{
      value:'',innerHTML:'',querySelector:node,
      setAttribute(k,v){this[k]=v;},replaceChildren(){this.innerHTML='';},focus(){this.focused=true;}
    });
    return nodes.get(id);
  }
  const get=id=>node('#cc-'+id);
  for(const [key,value] of Object.entries(makeContrastReview().selection)) {
    get(key).value=value;
    get(key).options=[{value}];
  }
  const main=node('main');
  renderContrasts(main);
  assert.match(main.innerHTML,/EEG and fMRI differences/);
  assert.match(main.innerHTML,/href="#research-labs\/connectome"/);
  assert.match(main.innerHTML,/CONNECTOME-CONTRASTS-RESULTS.md/);
  assert.match(main.innerHTML,/CC BY 4.0/);
  assert.match(get('summary').innerHTML,/Primary comparison/);
  assert.equal(get('export').disabled,false);
  assert.equal(node('.table-wrap').tabIndex,0);
  get('center').value='unknown';
  get('center').onchange();
  assert.equal(get('summary').innerHTML,'');
  assert.equal(get('export').disabled,true);
  assert.equal(get('csv').disabled,true);
  assert.match(get('status').textContent,/could not be verified/);
  get('reset').onclick();
  assert.ok(get('atlas').focused);
  assert.equal(get('center').value,'64Ch3T');
  assert.equal(get('csv').disabled,false);
  assert.match(get('detail').innerHTML,/325 pairs/);
});
