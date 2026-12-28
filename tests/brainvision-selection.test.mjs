import test from 'node:test';
import assert from 'node:assert/strict';
import {visitScreen,inventory} from '../web/lib/brainvision.mjs';
import {selection} from '../web/lib/brainvision-selection.mjs';

test('Visit screening reproduces all ten final cohort sizes and conserves exclusions',()=>{
  for(const row of inventory.contrasts){
    const visits=visitScreen(row);
    assert.equal(visits[2][2],row.candidatePeople);
    assert.equal(visits.reduce((n,v)=>n+v[3],row.candidatePeople),60);
  }
  assert.deepEqual(visitScreen(inventory.contrasts[0]),[[1,46,46,14],[2,47,46,0],[3,46,33,13]]);
});

test('Reject mixed releases and intersections outside attainable limits',()=>{
  for(const edit of [x=>x.commit='',x=>x.contrasts[0].visits[1].retained=20,
    x=>x.contrasts[0].visits[2].retained++,x=>x.contrasts[0].visits[0].both--]){
    const copy=structuredClone(selection);
    edit(copy);
    assert.throws(()=>visitScreen(inventory.contrasts[0],copy));
  }
});
