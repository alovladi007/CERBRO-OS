import test from 'node:test';
import assert from 'node:assert/strict';
import {pool,centerReport,checkCenters,checkSelection} from '../web/lib/center-sensitivity.mjs';
import {evidence} from '../web/lib/connectome-evidence.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-12);
const primary=evidence.studies['desikan-full'].measures.cohi.forward;

test('All 16 fixed comparisons reproduce from the four held-center results',()=>{
  let count=0;
  for(const [key,study] of Object.entries(evidence.studies))
    for(const method of Object.keys(study.measures))
      for(const direction of ['forward','reverse']){
        const result=study.measures[method][direction];
        count++;
        for(const mode of ['centers','people']){
          const r=centerReport(key,method,direction,mode);
          near(r.centers.gain,result.overall.gain);
          near(r.contributions.reduce((x,y)=>x+y,0),r[mode].gain);
          // Independent expansion of each center loss, one copy per person.
          const copies=result.sites.flatMap((s,i)=>Array(r.sizes[i]).fill(s));
          assert.equal(copies.length,72);
          const total=k=>copies.reduce((n,row)=>n+row[k],0);
          near(r.people.gain,1-total('mse')/total('baseline'));
          near(r.people.pairingGain,1-total('mse')/total('wrong'));
          r.leaveOut.forEach(({omitted,retained,summary,change},i)=>{
            assert.equal(omitted,r.keys[i]);
            assert.equal(retained,72-r.sizes[i]);
            assert.equal(summary.weights[i],0);
            const loss=k=>result.sites.reduce((n,row,j)=>j===i?n:n+row[k]*(mode==='people'?r.sizes[j]:1),0);
            near(summary.gain,1-loss('mse')/loss('baseline'));
            near(change,summary.gain-r[mode].gain);
          });
        }
      }
  assert.equal(count,16);
});

test('Forward loss excess survives each omission while reverse Destrieux changes sign under reweighting',()=>{
  const r=centerReport('desikan-full','cohi','forward');
  near(r.centers.gain,-.1438668432416199);
  assert.equal((r.people.gain*100).toFixed(2),'-18.60');
  assert.ok(r.leaveOut.every(x=>x.summary.gain<0));
  const reverse=centerReport('destrieux-full','cohi','reverse');
  assert.ok(reverse.centers.gain>0&&reverse.people.gain<0);
});

test('Inner validation minima, selection counts and held-center errors agree',()=>{
  const check=checkSelection();
  assert.deepEqual(check.rows.map(r=>r.selected),['mean','mean',100,100]);
  assert.deepEqual(check.rows.map(r=>r.frequency),[.9344,.6647,.5692,.3949]);
  near(check.nested,-.0006796022950015246);
  assert.ok(check.rows.every(r=>r.margin>0));
  for(const edit of [f=>f.selected[0]=1,f=>f.validation[3][0]=0,f=>f.held[0][2]=0,
    f=>f.bootstrap.selectionCounts[1][0]++,f=>f.held[1][1]+=.001,f=>f.nested=0]){
    const followup=structuredClone(evidence.followup);
    edit(followup);
    assert.throws(()=>checkSelection({...evidence,followup}));
  }
});

test('Inconsistent weights, published ratios and invalid studies fail closed',()=>{
  for(const w of [[0,0,0,0],[1,2,-1,0],[1,1,1],Array(4),[1,2,NaN,1]])
    assert.throws(()=>pool(primary.sites,w));
  for(const field of ['mse','baseline','wrong','gain','pairingGain','correlation','baselineCorrelation']){
    const edited=structuredClone(primary);
    edited.sites[2][field]+=.005;
    assert.throws(()=>checkCenters(edited));
  }
  for(const args of [['bad','cohi','forward'],['desikan-short','hilb_Ortho','forward'],
    ['desikan-full','cohi','__proto__'],['desikan-full','cohi','forward','arbitrary']])
    assert.throws(()=>centerReport(...args));
});
