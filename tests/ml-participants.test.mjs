import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  participantFolds, participantColumns, trainEvaluate, aucDeLong, rng,
} from '../web/lib/ml.mjs';
import { trainReport, optimismBootstrap } from '../web/lib/ml-pipeline.mjs';
import { concordance } from '../web/lib/oncology.mjs';
import { modelCard, tripodDraft } from '../web/lib/ml-report.mjs';

const numeric = name => ({name,kind:'numeric'});
const mean = a => a.reduce((x,y)=>x+y,0)/a.length;
const near = (a,b) => assert.ok(Math.abs(a-b)<1e-11, 'Expected '+a+' to equal '+b);
const binary = {type:'binary',column:'label',positive:'1'};
const survival = {type:'survival',time:'time',event:'label'};
function fixture(n=36) {
  const rows = Array.from({length:n},(_,i)=>Array.from({length:2+i%3},(_,j)=>[
    940000001+i,i%2,(i*17+j)%11,(i+j)%5,i%3,3+(i*23)%39,
    String(940000001+i).padStart(12,'0'),610000001+i*7,'hidden-'+i,i*10+j,
  ])).flat();
  return {headers:['owner','label','x','y','site','time','clone','shifted','opaque','session_id'],
    rows,participant:'owner',outcome:binary,features:['x','y'].map(numeric),model:'tree',
    params:{tune:true},folds:3,seed:17,importance:false};
}
function checkPartition(a,people,rows) {
  assert.equal(a.people+a.trainingPeople,people);
  assert.equal(a.rows+a.trainingRows,rows);
  assert.ok(a.people>0 && a.trainingPeople>0);
}
function checkTuning(entries,people,rows,n) {
  assert.equal(entries.length,n);
  assert.equal(entries.reduce((sum,a)=>sum+a.people,0),people);
  assert.equal(entries.reduce((sum,a)=>sum+a.rows,0),rows);
  for (const e of entries) checkPartition(e,people,rows);
}

test('assignment is deterministic, class-aware, and isolates mixed labels and equivalent numeric or text keys',()=>{
  const weights=[60,2,5,2,8,3,1,4,3,5,2,4,2,2,5,1,1,2];
  const ids=[], labels=[];
  weights.forEach((n,p)=>{
    for (let i=0;i<n;i++) {
      ids.push(p===0 ? (i%2?'  Foo  ':'foo') : i%2 ? '00'+p+'.0' : p);
      labels.push(p%4===0 ? i%2 : p%2);
    }
  });
  const f=participantFolds(labels,ids,4,782);
  assert.deepEqual(f,participantFolds(labels,ids,4,782));
  assert.notDeepEqual(f,participantFolds(labels,ids,4,83));
  let start=0;
  for (const n of weights) {
    assert.equal(new Set(f.slice(start,start+n)).size,1);
    start+=n;
  }
  for (let i=0;i<4;i++) assert.equal(new Set(labels.filter((_,j)=>f[j]===i)).size,2);
  assert.throws(()=>participantFolds([0],[1,1],2),/align/);
  assert.throws(()=>participantFolds([0,1],[1,1],2),/distinct participant/);
  assert.throws(()=>participantFolds([0,0,1,1],[1,2,3,3],2),/Each class/);
  assert.throws(()=>participantFolds([1,0,0,0],[1,2,3,4],2,8,true),/event/);
  assert.throws(()=>participantFolds([1,1,1],[1,2,3],2,8,true),/two participants/);
});

test('identifiers, aliases and missing keys are rejected before fitting even for incomplete outcomes',()=>{
  const s=fixture(), {headers,rows}=s;
  const blocked=participantColumns(headers,rows,'owner');
  assert.deepEqual([...blocked].sort(),[0,5,6,7,8,9]);
  for (const idx of blocked) {
    assert.throws(()=>trainEvaluate({...s,features:[numeric(headers[idx])]}),/identifiers/);
    assert.throws(()=>trainEvaluate({...s,site:headers[idx]}),/identifiers/);
    assert.throws(()=>trainEvaluate({...s,subgroup:headers[idx]}),/identifiers/);
  }
  assert.throws(()=>trainEvaluate({...s,participant:'absent'}),/existing/);
  assert.throws(()=>trainEvaluate({...s,outcome:{...binary,column:'owner'}}),/identifiers/);
  assert.throws(()=>trainEvaluate({...s,outcome:{...binary,column:'opaque'}}),/identifiers/);
  assert.throws(()=>trainEvaluate({...s,outcome:{...survival,time:'clone'},model:'cox_enet'}),/identifiers/);
  for (const bad of [null,undefined,' ','NA','naN','a\tb',NaN,Infinity,{},Number.MAX_SAFE_INTEGER+1]) {
    assert.throws(()=>trainEvaluate({...s,rows:[[bad,'',0],...rows]}),/key is missing/);
  }
  const invalid=[...rows[0]];
  invalid[1]=''; invalid[7]=0;
  assert.throws(()=>trainEvaluate({...s,features:[numeric('shifted')],rows:[...rows,invalid]}),/identifiers/);
  assert.throws(()=>optimismBootstrap(s),/Row-based/);
  const crossed=fixture();
  crossed.rows[0][4]=1;
  assert.throws(()=>trainEvaluate({...crossed,site:'site'}),/single nonmissing site/);
  crossed.rows[0][4]='';
  assert.throws(()=>trainEvaluate({...crossed,site:'site'}),/single nonmissing site/);
});

test('tuning fails explicitly when outer people support three folds but inner people cannot',()=>{
  const s=fixture(6);
  assert.equal(trainEvaluate({...s,params:{}}).grouping.people,6);
  assert.throws(()=>trainEvaluate(s),/Each class/);
  const sparse=trainEvaluate({...fixture(4),folds:2,params:{}});
  assert.ok(sparse.grouping.interval.valid<190);
  assert.equal(sparse.grouping.interval.lower,null);
  assert.equal(sparse.pooled.lower,null);
  assert.equal(modelCard(sparse).validation.performance.aucCI,null);
});

test('repeated, site and full-data fits reconcile unique people, observations and inner validation counts',()=>{
  const s=fixture();
  const dropped=[...s.rows[0]];
  dropped[0]=949999999; dropped[1]='';
  const r=trainReport({...s,rows:[...s.rows,dropped],site:'site',subgroup:'site',repeats:2});
  assert.equal(r.n,108);
  assert.equal(r.grouping.people,36);
  assert.equal(r.grouping.inputPeople,37);
  assert.equal(r.grouping.minRows,2);
  assert.equal(r.grouping.maxRows,4);
  assert.equal(r.finalModel.trainedOn.participants,36);
  assert.deepEqual(r.features,['x','y']);
  assert.equal(r.perFold.length,6);
  assert.equal(r.sites.length,3);
  for (const group of r.subgroups) {
    assert.equal(group.people,12);
    assert.ok(!('lower' in group));
  }
  for (const e of [...r.perFold,...r.sites]) {
    assert.equal(e.error,undefined);
    checkPartition(e,36,108);
    checkTuning(e.inner,e.trainingPeople,e.trainingRows,3);
  }
  for (const repeat of [0,1]) {
    const folds=r.perFold.filter(f=>f.repeat===repeat);
    assert.equal(folds.reduce((a,b)=>a+b.people,0),36);
    assert.equal(folds.reduce((a,b)=>a+b.n,0),108);
  }
  checkTuning(r.grouping.refitInner,36,108,3);
  assert.ok(r.calibration.every(c=>!('lower' in c)));
  assert.equal(r.pooled.se,null);
  const meta={dataName:'filename-940000001.csv',createdAt:'fixed'};
  const card=modelCard(r,meta), draft=tripodDraft(r,meta);
  assert.equal(card.data.name,null);
  assert.equal(card.data.participants,36);
  assert.equal(card.validation.participants.people,36);
  assert.match(draft,/36 participants analysed/);
  assert.match(draft,/Participant bootstrap/);
  assert.match(draft,/row-weighted accuracy/);
  assert.doesNotMatch(JSON.stringify([r,card,draft]),/hidden-|9400000\d\d|610000\d{3}|949999999|filename-|DeLong/);
});

// Reference check expands every bootstrap sample explicitly, including ties and repeated people.
function checkInterval(r,s) {
  const {oof}=r, random=rng(s.seed+3), blocks=new Map();
  s.rows.forEach(([id],i)=>{
    if (!blocks.has(id)) blocks.set(id,[]);
    blocks.get(id).push(i);
  });
  const groups=[...blocks.values()], values=[];
  for (let b=0;b<200;b++) {
    const indices=groups.flatMap(()=>groups[Math.floor(random()*groups.length)]);
    const pick=x=>indices.map(i=>x[i]);
    const score=oof.y ? aucDeLong(pick(oof.y),pick(oof.prob)).auc :
      concordance(pick(oof.time),pick(oof.status),pick(oof.risk));
    if (Number.isFinite(score)) values.push(score);
  }
  values.sort((a,b)=>a-b);
  const q=p=>{
    const x=p*(values.length-1), k=Math.floor(x);
    return values[k]+(x-k)*(values[k+1]-values[k]);
  };
  assert.ok(values.length>=190);
  assert.equal(r.grouping.interval.valid,values.length);
  near(r.grouping.interval.lower,q(.025));
  near(r.grouping.interval.upper,q(.975));
}

test('unequal numbers of rows change the estimand, bootstrap follows whole people at fixed predictions',()=>{
  const s=fixture(), r=trainEvaluate(s), {prob,y}=r.oof;
  const ids=[...new Set(s.rows.map(row=>row[0]))];
  const error=prob.map((p,i)=>(p-y[i])**2);
  const correct=prob.map((p,i)=>+(Number(p>=.5)===y[i]));
  const personMean=a=>mean(ids.map(id=>mean(a.filter((_,i)=>s.rows[i][0]===id))));
  near(r.grouping.accuracy.rowWeighted,mean(correct));
  near(r.grouping.accuracy.participantWeighted,personMean(correct));
  near(r.grouping.brier.rowWeighted,mean(error));
  near(r.grouping.brier.participantWeighted,personMean(error));
  assert.notEqual(mean(correct),personMean(correct));
  checkInterval(r,s);
});

test('adversarial participant signatures let a row split memorize arbitrary labels, blocked CV removes the advantage',()=>{
  const features=Array.from({length:24},(_,i)=>numeric('channel'+i));
  const rows=features.flatMap((_,i)=>Array.from({length:6},()=>[i+100,i%2,...features.map((_,j)=>+(i===j))]));
  const spec={headers:['owner','label',...features.map(f=>f.name)],rows,model:'tree',outcome:binary,
    features,folds:4,params:{minLeaf:1,maxDepth:40},importance:false,seed:122};
  const rowWise=trainEvaluate(spec), heldOut=trainEvaluate({...spec,participant:'owner'});
  assert.equal(rowWise.pooled.auc,1);
  assert.ok(rowWise.oof.prob.every((p,i)=>Number(p>=.5)===rowWise.oof.y[i]));
  assert.equal(heldOut.grouping.accuracy.participantWeighted,.5);
  assert.equal(heldOut.pooled.auc,.5);
  assert.equal(heldOut.grouping.people,24);
  assert.ok(!('grouping' in rowWise));
});

test('inner preprocessing cannot borrow even a median from the inner validation people',()=>{
  const s=fixture();
  const assigned=(rows,seed)=>participantFolds(rows.map(r=>r[1]),rows.map(r=>r[0]),3,seed);
  const outer=assigned(s.rows,s.seed), training=s.rows.filter((_,i)=>outer[i]!==0);
  for (const [model,offset] of [['tree',211],['logit_enet',101]]) {
    const inner=assigned(training,s.seed+offset);
    const hidden=new Set(training.filter((_,i)=>inner[i]!==0));
    const rows=s.rows.map(r=>r.map((v,j)=>j===2 && hidden.has(r)?'':v));
    assert.throws(()=>trainEvaluate({...s,rows,model,params:{tune:true,innerFolds:3,nlambda:4}}),/no numeric values/);
  }
});

test('elastic-net tuning resists changes to other held-out rows in the same outer fold',()=>{
  const s=fixture(24);
  const outer=participantFolds(s.rows.map(r=>r[1]),s.rows.map(r=>r[0]),3,s.seed);
  const changed=outer.indexOf(0);
  const rows=s.rows.map(r=>[...r]);
  rows[changed][2]=1e6;
  rows[changed][3]='previously unseen';
  const spec={...s,model:'logit_enet',features:[numeric('x'),{name:'y',kind:'categorical'}],
    params:{innerFolds:3,nlambda:4,classWeight:'balanced'}};
  const fixed=trainEvaluate(spec), altered=trainEvaluate({...spec,rows});
  for (let i=0;i<rows.length;i++) if (outer[i]===0 && i!==changed)
    near(fixed.oof.prob[i],altered.oof.prob[i]);
  for (const f of fixed.perFold) checkTuning(f.inner,f.trainingPeople,f.trainingRows,3);
});

test('survival validation requires a preset horizon, nests Cox tuning, and checks fixed-prediction C intervals',()=>{
  const s={...fixture(24),model:'cox_enet',outcome:survival,params:{innerFolds:3,nlambda:4}};
  assert.throws(()=>trainEvaluate(s),/horizon/);
  const r=trainEvaluate({...s,horizon:12});
  assert.equal(r.grouping.people,24);
  for (const f of r.perFold) checkTuning(f.inner,f.trainingPeople,f.trainingRows,3);
  assert.equal(r.pooled.cCI.method,'Participant bootstrap');
  checkInterval(r,s);
  assert.match(tripodDraft(r),/does not model recurrent events/);
});

test('the pre-existing independent-row report and exports still replay identically',()=>{
  const rows=Array.from({length:60},(_,i)=>[String(i%2),i%7?String(i%13):'',String(i%6),String(4+i%41)]);
  const r=trainReport({headers:['label','x','region','time'],rows,
    features:[numeric('x'),{name:'region',kind:'categorical'}],outcome:binary,model:'tree',
    params:{tune:true},folds:3,seed:17,importance:false});
  delete r.ms;
  const payload=JSON.stringify([r,modelCard(r,{createdAt:'fixed'}),tripodDraft(r)]);
  assert.equal(createHash('sha256').update(payload).digest('hex'),
    '06aae986342f891a52395dc2fd762c4d118c973cd9199462d165ea5f11aa3e74');
});
