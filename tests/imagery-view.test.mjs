import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {wireReplay} from '../web/app/js/views/eeg-replay.mjs';
import {pairSection,comparisonBody,wirePairs} from '../web/app/js/views/imagery-pairs.mjs';
import {evidence} from '../web/lib/motor-imagery-evidence.mjs';

function elements(){
  const elements={};
  const get=key=>elements[key]??={disabled:false,textContent:'',isConnected:true,focus(){this.focused=true;}};
  get('comparison').value='post';
  get('files').files=Array.from({length:328},()=>({}));
  return get;
}

test('Known transition counts, possible ranges and verified counts have distinct labels',()=>{
  assert.match(pairSection,/id="mi-pairs-export" disabled/);
  const fixed=comparisonBody('post');
  assert.match(fixed,/Exact counts from published transitions/);
  for(const text of ['76.27%','57.01%','-345','1,791','127'])assert.ok(fixed.includes(text));
  const controls=comparisonBody('order');
  assert.match(controls,/possible counts/);
  assert.match(controls,/276/);
  assert.match(controls,/600/);
  assert.ok(controls.includes('324–817'));
  const timing=comparisonBody('timing');
  assert.match(timing,/69–879/);
  assert.match(timing,/two independent calculations/);
  assert.match(timing,/322/);
  assert.match(timing,/260/);
  assert.match(comparisonBody('personalization'),/641 trials/);
  const cell={bothCorrect:3,corrected:9,lost:4,bothWrong:1};
  const replay=comparisonBody('timing',{pairs:{timing:[cell,cell]}});
  assert.match(replay,/Measured counts/);
  assert.match(replay,/>18<\/td>/);
});

test('Keyboard jumps target the file input and the comparison control',()=>{
  const get=elements(),clear=wirePairs(get);
  get('jump').onclick();
  assert.ok(get('files').focused);
  get('back').onclick();
  assert.ok(get('comparison').focused);
  clear(null);
  assert.ok(get('pairs-export').disabled);
  assert.throws(()=>clear({overlap:{}}));
  assert.ok(get('pairs-export').disabled);
});

test('A cancelled worker cannot publish stale data during the next replay',t=>{
  const get=elements(), reports=[], workers=[];
  const original={Worker:globalThis.Worker,MutationObserver:globalThis.MutationObserver};
  t.after(()=>Object.assign(globalThis,original));
  globalThis.Worker=class {
    constructor(){workers.push(this);}
    postMessage(files){assert.equal(files.length,328);}
    terminate(){this.stopped=true;}
  };
  globalThis.MutationObserver=class {observe(){} disconnect(){}};
  wireReplay({},get,evidence,'worker','test','OK',data=>{
    if(data?.bad)throw Error('Rejected');
    reports.push(data);
  });
  get('files').onchange();
  get('run').onclick();
  get('run').onclick();
  assert.equal(workers.length,1);
  workers[0].onmessage({data:{done:14}});
  assert.equal(get('progress').value,14);
  get('cancel').onclick();
  assert.equal(workers[0].stopped,true);
  get('run').onclick();
  workers[0].onmessage({data:{matched:true,report:{stale:true}}});
  workers[0].onerror();
  assert.ok(get('record').disabled);
  assert.ok(!workers[1].stopped);
  workers[1].onmessage({data:{matched:true,report:{bad:true}}});
  assert.match(get('status').textContent,/checks failed/);
  assert.ok(get('record').disabled);
  get('run').onclick();
  workers[2].onmessage({data:{matched:true,report:{valid:true}}});
  assert.deepEqual(reports.filter(Boolean),[{valid:true}]);
  assert.equal(get('record').disabled,false);
  get('files').files=[];
  get('files').onchange();
  assert.ok(get('record').disabled);
  assert.equal(reports.at(-1),null);
});

test('Offline cache and study view include both sides of the replay',()=>{
  const read=file=>readFileSync(new URL('../web/'+file,import.meta.url),'utf8');
  const sw=read('sw.js');
  for(const path of ['lib/imagery-pairs-evidence.mjs','lib/imagery-overlap.mjs','app/js/views/imagery-pairs.mjs'])
    assert.ok(sw.includes("'/"+path+"'"));
  assert.ok(read('app/js/views/motor-imagery.mjs').includes('wirePairs(get)'));
});
