import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { tableFromBytes, runTable, checkTable, freezeTable, TABLE_LIMIT } from '../web/lib/table-replay.mjs';
import { createRun } from '../web/app/js/provenance.mjs';

const bytes=s=>new TextEncoder().encode(s);
const x=[1,3,2,5,7,8,4,9,1,3,5,8],y=[5,3,6,7,2,9,4,18,2,8,10,5];
const matrix=x.map((v,i)=>['participantcode-'+i,v,y[i],Number(i>=6),'"unselected, confidential"']);
const encode=rows=>bytes(['identifyingcolumn,x,y,group,privatefield',...rows.map(row=>row.join(','))].join('\n'));
const source=encode(matrix);
const spec={method:'paired',id:0,x:1,y:2,missing:'stop'};
const doRun=async (a=source,p=spec)=>runTable(a,await freezeTable(a,p));
const near=(a,b,tol=2e-8)=>assert.ok(Math.abs(a-b)<=tol,[a,b]);
const digest=value=>createHash('sha256').update(value).digest('hex');

test('four two-sided results agree with independent SciPy 1.17 calculations',async()=>{
  const paired=await doRun();
  const {estimate:e}=paired.result;
  near(e.value,1.9166666666667);near(e.p,.108491644787859);
  near(e.interval95[0],-.49832075044789);near(e.interval95[1],4.331654083781223);
  const welch=(await doRun(source,{...spec,x:3,method:'welch'})).result;
  near(welch.estimate.value,2.5);near(welch.estimate.p,.36335718119504806);
  near(welch.estimate.df,6.942794618714278);
  assert.deepEqual([welch.counts.group1,welch.counts.group0],[6,6]);
  const corr=(await doRun(source,{...spec,method:'pearson'})).result.estimate;
  near(corr.value,.5275528474532144);near(corr.p,.07794650729842417);
  near(corr.interval95[0],-.0664749551291154);near(corr.interval95[1],.8454754234190047);
  const slope=(await doRun(source,{...spec,method:'slope'})).result.estimate;
  near(slope.value,.8346153846153846);near(slope.p,corr.p);near(slope.rSquared,corr.value**2);
});

test('opaque aggregate and project record reproduce, without names, observations or headers',async()=>{
  const report=await doRun(), {recipe,schema,result,sha256}=report;
  assert.equal(recipe.fileSha256,digest(source));
  assert.equal(sha256,digest(JSON.stringify({schema,recipe,result})));
  const record=await createRun('table-replay',recipe,result,{methodVersion:recipe.schema,resultData:{schema,recipe,result}});
  assert.equal(record.fullResultSha256,sha256);
  assert.doesNotMatch(JSON.stringify([report,record]),/identifyingcolumn|privatefield|participantcode|unselected|confidential/);
  for(const obj of [recipe,report]) {
    const r=await checkTable(source,JSON.stringify(obj));
    assert.equal(r.report,obj===report);assert.deepEqual(r.actual,report);
  }
  const changing=structuredClone(recipe);
  const work=runTable(source,changing);changing.plan.method='slope';changing.sha256='0'.repeat(64);
  assert.deepEqual(await work,report);
});

test('changed source encoding, columns, methods or outputs cannot silently reuse a recipe',async()=>{
  const report=await doRun();
  const p=report.recipe;
  await assert.rejects(runTable(bytes(new TextDecoder().decode(source)+'\n'),p),/bytes/);
  for(const plan of [{...spec,x:2},{...spec,id:-1},{...spec,method:'__proto__'},{...spec,key:0},{...spec,missing:'ignore'}])
    await assert.rejects(freezeTable(source,plan));
  for(const r of [{...p,plan:{...spec,method:'slope'}},{...p,fields:p.fields+1},{...p,other:1},{...p,records:10},{...p,schema:'next'}])
    await assert.rejects(runTable(source,r));
  for(const r of [{...report,extra:true},{...report,sha256:'a'.repeat(64)},{...report,result:{...report.result,counts:{used:13}}}])
    await assert.rejects(checkTable(source,JSON.stringify(r)),/reproduce/);
  await assert.rejects(checkTable(source,' '.repeat(9000)));
});

test('exclusions count overlapping missing columns once and preserve all invalid-row checks',async()=>{
  const rows=structuredClone(matrix);
  rows[0][1]='NA';rows[1][2]='.';rows[2][1]='null';rows[2][2]='N/A';
  await assert.rejects(doRun(encode(rows)),/frozen policy/);
  const complete={...spec,missing:'complete'};
  assert.deepEqual((await doRun(encode(rows),complete)).result.counts,{used:9,dropped:3,missingX:2,missingY:2,both:1});
  for(const id of ['', 'NA','Unknown','ParticipantCode-1','  participantcode-1 ']) {
    rows[0][0]=id;
    await assert.rejects(doRun(encode(rows),complete),/person code/);
  }
  rows[0][0]='first';
  for(const v of ['0x21','Infinity','NaN','1e500','12e12','2 weeks','1.0.1','1,4']) {
    rows[0][2]=v;
    await assert.rejects(doRun(encode(rows),complete));
  }
});

test('rejects unstable inference and insufficient complete people in a group',async()=>{
  await assert.rejects(doRun(encode(matrix.slice(0,4))),/five/);
  const welch={...spec,method:'welch',x:3};
  await assert.rejects(doRun(encode(matrix.slice(0,10)),welch),/group needs/);
  await assert.rejects(doRun(source,{...welch,x:1}),/exactly/);
  const constant=encode(matrix.map(row=>[row[0],row[1],row[1]+1,row[3],'']));
  await assert.rejects(doRun(constant),/zero variation/);
  await assert.rejects(doRun(constant,{...spec,method:'slope'}),/dependence/);
  const fixed=encode(matrix.map(row=>[row[0],1,1,row[3],'']));
  await assert.rejects(doRun(fixed,welch),/zero variation/);
  await assert.rejects(doRun(fixed,{...spec,method:'pearson'}),/vary/);
});

test('bounded UTF-8 tables preserve quoted newlines and reject malformed records and silent drops',()=>{
  const t=tableFromBytes(bytes('\ufeffa\tb\tc\r\nsec\t"with ""quote""\nnewline"\t4\r\n'));
  assert.deepEqual(t.rows,[['sec','with "quote"\nnewline','4']]);
  for(const raw of ['a,a,b\n1,2,3','a,b,c\nx,1,2\n\n','a,b,c\nx,1,2\n,,','a,b,c\nx,"a,2','a,b,c\nn,"2"x,3',
    'a,b,c\ns"m,2,3','a,b,c\ns,1','a,b,c\ns,\0,2','a,b,c\n'+'p,1,2\n'.repeat(50001),'z,'.repeat(102)+'n\n1,2,3']) {
    assert.throws(()=>tableFromBytes(bytes(raw)));
  }
  for(const b of [new Uint8Array([0xff]),new Uint8Array(0),new Uint8Array(TABLE_LIMIT+1)])assert.throws(()=>tableFromBytes(b));
});
