import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewCaches, readCacheReport } from '../web/lib/eeg-cache-review.mjs';
import { snapshot } from '../web/lib/input-checks.mjs';
import { readFileSync } from 'node:fs';

const {phys,bnci,cho} = snapshot.studies;
const encode = x => JSON.stringify(x,null,2)+'\n';
const file = x => new Blob([encode(x)]);
function report() {
  return {
    completeInputs:[],
    groups:{
      cho:{expected:52,manifestSha256:cho.manifestSha256,missing:0,packed:0,rejected:0,verified:52},
      graz:{expected:18,manifestSha256:bnci.manifestSha256,missing:0,packed:0,rejected:1,verified:17},
      source:{expected:327,manifestSha256:phys.indexSha256,missing:303,packed:1,rejected:0,verified:24},
    },
    omitted:[],
    pilot:{absentFromCache:0,archiveSha256:'084df384caf4acb7847cadbd24f52a9b472440c65b81e1b4df221a01476ca8ba',
      creditedToCache:0,matchingReleaseFiles:24},
    schema:'cerebro-eeg-cache-recovery-v1',
    scope:'Recording inputs only. No training, scoring, eligibility or transfer approval.',
  };
}

test('external completeness depends on the source, packed files and the overlapping kit earn no second credit',async()=>{
  const x=report(), result=await reviewCaches(file(x));
  assert.deepEqual(result.rows.map(r=>r.state),['Incomplete','Incomplete','Needs PhysioNet']);
  assert.equal(result.rows[0].verified,24);
  x.groups.source.verified=327;
  x.groups.source.missing=0;
  x.completeInputs=['source','cho'];
  assert.deepEqual((await reviewCaches(file(x))).rows.map(r=>r.state),['Inputs present','Incomplete','Inputs present']);
});

test('signed count changes distinguish omission from zero coverage in either report',async()=>{
  const now=report(), before=report();
  before.groups.source.verified+=20;
  before.groups.source.missing-=20;
  delete before.groups.graz;
  before.omitted=['graz'];
  before.pilot=null;
  assert.deepEqual((await reviewCaches(file(now),file(before))).rows.map(r=>r.change),[-20,null,0]);
  const reversed=await reviewCaches(file(before),file(now));
  assert.equal(reversed.rows[0].change,20);
  assert.equal(reversed.rows[1].included,false);
  assert.equal(reversed.pilotAbsent,null);
});

test('malformed, stale, extra or contradictory fields withhold both reports',async()=>{
  for (const edit of [
    x=>x.groups.cho.packed=1, x=>x.groups.source.packed=25, x=>x.groups.source.missing--,
    x=>x.groups.source.verified=true, x=>x.groups.source.expected=328, x=>x.groups.source.rejected=-1,
    x=>x.groups.graz.manifestSha256=phys.indexSha256, x=>x.completeInputs=['cho'], x=>x.omitted=['graz'],
    x=>x.groups.source.unknown='sensitive', x=>x.pilot.creditedToCache=1, x=>x.pilot.absentFromCache=25,
    x=>x.pilot.archiveSha256='a'.repeat(64), x=>x.groups.private={}, x=>x.scope='approved',
    x=>{ x.groups.source.verified=23; x.groups.source.missing=304; },
    x=>{ delete x.groups.source; x.omitted=['source']; },
  ]) {
    const x=report();
    edit(x);
    await assert.rejects(reviewCaches(file(report()),file(x)));
    await assert.rejects(readCacheReport(file(x)));
  }
});

test('refuse duplicated keys, malformed UTF-8, extra bytes and oversized input before reading',async()=>{
  const text=encode(report());
  for(const body of [text.replace('"pilot":','"pilot": null, "pilot":'),text+' ',text.slice(0,-1),
    '\uFEFF'+text, new Uint8Array([255]),'']) await assert.rejects(readCacheReport(new Blob([body])));
  const large=new Blob([' '.repeat(4097)]);
  let read=false;
  large.arrayBuffer=()=>{read=true;};
  await assert.rejects(readCacheReport(large));
  assert.equal(read,false);
  const shell=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
  for(const path of ['lib/eeg-cache-review.mjs','app/js/views/eeg-cache-review.mjs'])
    assert.ok(shell.includes("'/"+path+"'"));
});
