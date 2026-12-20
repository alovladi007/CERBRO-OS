import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evidence} from '../web/lib/connectome-evidence.mjs';
import {plan,transforms,blocks,verifiedComparison,transform,residuals,decompose} from '../web/lib/atlas-robustness.mjs';
import {blockTable,mirrorTable,wireRobustness} from '../web/app/js/views/atlas-robustness.mjs';

const near=(a,b,t=1e-12)=>assert.ok(Math.abs(a-b)<t,a+' differs from '+b);
const source=name=>evidence.studies[name+'-full'].atlas;

test('Clipping uses linear quantiles and ranks average ties without sorting the inputs in place',()=>{
  const original=[4,2,4,2,10];
  assert.deepEqual(transform(original,'ranks'),[3.5,1.5,3.5,1.5,5]);
  assert.deepEqual(original,[4,2,4,2,10]);
  const clipped=transform(Array.from({length:11},(_,i)=>i),'clipped');
  near(clipped[0],.25);near(clipped[10],9.75);
  assert.throws(()=>transform([2,NaN],'original'));
  assert.throws(()=>transform([0,1],'other'));
});

test('Both designs remove arbitrary endpoint shifts and leave no residual endpoint sums',()=>{
  for(const m of [4,9,34,74])for(const cross of [false,true]){
    const rows=[];
    for(let i=0;i<m;i++)for(let j=0;j<m;j++)
      if(cross?i!==j:i<j)rows.push({i,j});
    const values=rows.map(({i,j})=>Math.cos(i*j*.82)+Math.sin(i+2*j));
    const shifted=rows.map(({i,j},k)=>values[k]+8+Math.sqrt(i)+(cross?Math.sin(j):Math.sqrt(j)));
    const a=residuals(rows,values,m,cross),b=residuals(rows,shifted,m,cross);
    const u=Array(m).fill(0),v=cross?Array(m).fill(0):u;
    for(const [k,{i,j}] of rows.entries()){
      near(a[k],b[k]);
      u[i]+=a[k];v[j]+=a[k];
    }
    for(const x of [...u,...v])near(x,0,1e-10);
  }
});

test('A mirrored tie gives undefined difference similarity, and reversing orientations has no effect',()=>{
  const a=Array.from({length:10},(_,i)=>({alpha:Math.cos(i),fmri:Math.sin(i)}));
  const b=a.map(r=>({alpha:r.fmri,fmri:-r.alpha}));
  assert.equal(decompose(a,a).difference,null);
  assert.equal(decompose(a,a).alphaFraction,0);
  const original=decompose(a,b), reverse=decompose(a.map((r,i)=>i%2?r:b[i]),b.map((r,i)=>i%2?r:a[i]));
  assert.deepEqual(original,reverse);
  assert.throws(()=>decompose(a,[]));
});

test('Pinned group comparisons and mirror summaries reproduce the independent least-squares values',async()=>{
  assert.equal(plan,'bb187aace06bbe9f6f3ca19175ce7ddf571032de');
  for(const [name,m,means,within,cross] of [
    ['desikan',34,[.470972,.460003,.403658],[-.004023,.513854],[-.042581,.440477]],
    ['destrieux',74,[.441773,.436726,.369328],[.011800,.501959],[.001072,.369559]]
  ]){
    const ref=await verifiedComparison(source(name),name);
    assert.equal(ref.omittedHomologues,m);
    for(const [index,t] of transforms.entries()){
      const r=ref.results[t];
      near(r.equalBlockMean,means[index],6e-7);
      assert.equal(blocks.reduce((s,k)=>s+r.scores[k].n,0),2*m*(m-1));
      assert.ok(blockTable(ref,t).includes(means[index].toFixed(4)));
      for(const k of blocks)assert.ok(r.scores[k].adjusted>0);
    }
    for(const [key,expected] of [['within',within],['cross',cross]]){
      const result=ref.mirror[key];
      assert.equal(result.pairs,m*(m-1)/2);
      near(result.difference,expected[0],6e-7);
      near(result.shared,expected[1],6e-7);
      assert.ok(mirrorTable(ref).includes(result.difference.toFixed(4)));
    }
    const changed=structuredClone(source(name));
    changed.fmri[0]+=.0001;
    await assert.rejects(verifiedComparison(changed,name));
  }
});

test('Only the most recently selected atlas can populate the table and export',async()=>{
  const fields={},get=k=>fields[k]??={isConnected:true,value:'original'};
  const update=wireRobustness(get);
  await Promise.all([update('desikan'),update('destrieux')]);
  assert.ok(get('blocks').innerHTML.includes('0.4418'));
  assert.equal(get('block-export').disabled,false);
  get('transform').value='ranks';get('transform').onchange();
  assert.ok(get('blocks').innerHTML.includes('0.3693'));
  await update('unavailable');
  assert.ok(get('block-export').disabled);
  assert.equal(get('block-export').onclick,null);
  const sw=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const path of ['lib','app/js/views'])assert.ok(sw.includes("'/"+path+"/atlas-robustness.mjs'"));
});
