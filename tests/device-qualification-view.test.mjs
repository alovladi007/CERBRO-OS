import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {blankBenchInputs,render} from '../web/app/js/views/device-qualification.mjs';
import {freezeDevice} from '../web/lib/device-qualification.mjs';

function fixtures() {
  const utc=s=>new Date(Date.UTC(2024,0,1,12,0,s)).toISOString();
  const {registration,runs}=blankBenchInputs();
  const {plan}=registration;
  Object.assign(plan,{approvedAt:utc(1),minSamples:5,limitSource:'private-limit',origin:'synthetic'});
  Object.assign(plan.equipment.device,{model:'private-test',serial:'private-D',firmware:'private-firmware'});
  Object.assign(plan.equipment.reference,{model:'private-ref',serial:'private-R',firmware:'private-revision',
    certificate:'private-cert',calibratedAt:utc(0),expiresAt:utc(59)});
  Object.assign(plan.equipment.settings,{sampleHz:10,referenceUnit:'uV',measuredUnit:'uV',
    filters:'private-setting',gain:1,montage:'private-control'});
  Object.assign(plan.channels[0],{measured:'private-c',reference:'private-a',peakUv:.25,
    rmsUv:.2,trendUvPerSecond:.2,minCalibrationSpanUv:3,minSpanFraction:.35,gainRange:[1,3],maxOffsetUv:1});
  Object.assign(plan.timingLimits,{maxStepErrorMs:1,maxPairSkewMs:2,maxClockPpm:100,
    maxTriggerDelayMs:2,maxTriggerResidualMs:.2,minMarkerCoverage:.5});
  registration.frozenAt=utc(24);
  [registration.calibration,registration.validation,runs[0]].forEach((r,i)=>{
    Object.assign(r,{equipment:structuredClone(plan.equipment),session:'private-session'+i,
      operator:'private-operator',startedAt:utc(10+10*i),
      sourceSha256:createHash('sha256').update('private'+i).digest('hex'),
      markers:[['private-h',0,0],['private-i',200,200],['private-j',400,400]]});
    const x=[-2,-1,0,1,2];
    Object.assign(r.reference,{channels:['private-a'],unit:'uV',rows:x.map((v,k)=>[k*100,v])});
    Object.assign(r.measured,{channels:['private-c'],unit:'uV',rows:x.map((v,k)=>[k*100,2*v+i/100])});
  });
  return {registration,runs};
}

function shell(t) {
  const nodes=new Map();
  let removed;
  const stubs={
    MutationObserver:class {constructor(fn){removed=fn;} observe(){} disconnect(){}},
    window:{addEventListener(){},removeEventListener(){}}
  };
  for(const [name,value] of Object.entries(stubs)) {
    const saved=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,value});
    t.after(()=>{if(saved)Object.defineProperty(globalThis,name,saved);else delete globalThis[name];});
  }
  function node(selector) {
    if(!nodes.has(selector)) nodes.set(selector,{
      isConnected:true,innerHTML:'',value:'',files:[],focus(){this.focused=true;},querySelector:node,
      querySelectorAll(){return [];},setAttribute(name,value){this[name]=value;},
      replaceChildren(){this.innerHTML='';}
    });
    return nodes.get(selector);
  }
  const get=id=>node('#dq-'+id);
  const main=node('main');
  render(main);
  function paste(id,value) {
    const field=get(id+'-json');
    field.value=typeof value==='string'?value:JSON.stringify(value);
    field.oninput();
  }
  return {get,paste,main,dispose:()=>{get('work').isConnected=false;removed();}};
}

test('Outlines contain no prefilled identity, acceptance thresholds or measurement evidence',async()=>{
  const {registration,runs}=blankBenchInputs();
  assert.equal(registration.plan.origin,'');
  assert.equal(registration.plan.channels[0].peakUv,null);
  assert.equal(runs.length,1);
  assert.equal(runs[0].operator,'');
  registration.plan.equipment.device.serial='edited';
  assert.equal(registration.calibration.equipment.device.serial,'');
  assert.equal(runs[0].equipment.device.serial,'');
  await assert.rejects(freezeDevice(registration));
});

test('View keeps identifiers out of result panels, invalidates stale decisions and preserves failed timing',async t=>{
  const {get,paste,main,dispose}=shell(t);
  const {registration,runs}=fixtures();
  assert.match(main.innerHTML,/Device qualification/);
  assert.match(main.innerHTML,/DEVICE-QUALIFICATION.md/);
  assert.equal(get('freeze').disabled,true);
  assert.equal(get('export').disabled,true);
  paste('registration',registration);
  paste('runs',runs);
  await get('freeze').onclick();
  assert.equal(get('score').disabled,false);
  await get('score').onclick();
  assert.equal(get('export').disabled,false);
  assert.match(get('results').innerHTML,/Within declared limits/);
  assert.doesNotMatch(get('preview').innerHTML+get('results').innerHTML,/private-|2024-|undefined|NaN/);
  runs[0].measured.rows.splice(2,1);
  paste('runs',runs);
  assert.equal(get('results').hidden,true);
  assert.equal(get('export').disabled,true);
  await get('score').onclick();
  assert.match(get('results').innerHTML,/Signal scoring withheld/);
  assert.match(get('results').innerHTML,/Outside declared limits/);
  assert.equal(get('export').disabled,false);
  paste('registration','{"private-unclosed"');
  assert.equal(get('score').disabled,true);
  assert.equal(get('preview').hidden,true);
  await get('freeze').onclick();
  assert.match(get('status').textContent,/Invalid JSON/);
  assert.doesNotMatch(get('status').textContent,/private-/);
  get('finish').onclick();
  assert.equal(get('runs-json').value,'');
  assert.equal(get('registration').focused,true);
  dispose();
});

test('Clearing inputs during an asynchronous file read prevents stale preview and export',async t=>{
  const {get,dispose}=shell(t);
  let complete;
  const pending=new Promise(done=>{complete=done;});
  const data=new TextEncoder().encode(JSON.stringify(fixtures().registration));
  get('registration').files=[{size:data.length,arrayBuffer:()=>pending}];
  get('registration').onchange();
  const action=get('freeze').onclick();
  get('registration').files=[];
  get('clear').onclick();
  complete(data.buffer);
  await action;
  assert.equal(get('score').disabled,true);
  assert.equal(get('preview').hidden,true);
  assert.match(get('status').textContent,/cleared/);
  assert.equal(get('export').disabled,true);
  dispose();
});
