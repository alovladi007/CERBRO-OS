import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {readSleepRouting,routingDigest} from '../web/lib/sleep-routing.mjs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const original=read('docs/SLEEP-ROUTING-RESULTS.json').toString('utf8');
const invalid=/consistency checks/;
const changed=/released bytes/;

async function reject(...mutations){
  for(const mutate of mutations){
    const r=JSON.parse(original);
    mutate(r,r.comparisons);
    // These must fail the semantic checks before the final byte comparison.
    await assert.rejects(readSleepRouting(JSON.stringify(r)),invalid,String(mutate));
  }
}

function frozen(obj){
  assert.ok(Object.isFrozen(obj));
  for(const x of Object.values(obj))if(x && typeof x==='object')frozen(x);
}

test('the installed group report preserves the release bytes and all seven source commitments',async()=>{
  const result=await readSleepRouting();
  const {raw,report:r}=result;
  assert.equal(raw,original);
  assert.equal(Buffer.byteLength(raw),4976);
  assert.equal(digest(raw),routingDigest);
  assert.equal(routingDigest,'be979ff4de8e3cc8b81b275f3642fbd9aae23c9635320815a735240ef32fccf5');
  assert.deepEqual(await readSleepRouting(original),result);
  frozen(result);
  assert.throws(()=>{r.comparisons[0].personal.correct=22;},TypeError);
  assert.deepEqual(Object.keys(r.sourcesSha256).sort(),[
    'docs/SLEEP-ROUTING-PLAN.md','scripts/sleep-routing-audit.mjs','scripts/sleep_routing.py',
    'scripts/sleep_routing_scores.py','scripts/sleep_viewer_pairs.py','scripts/verify_edf_decoder.py',
    'web/lib/telemetry-pairs.mjs']);
  for(const [name,sha] of Object.entries(r.sourcesSha256))assert.equal(digest(read(name)),sha,name);
  assert.equal(r.planCommit,'f4889eb9cba72c05778dd5c12c81716210ca733d');
  assert.ok(read('scripts/sleep_routing.py').toString().includes(r.planCommit));
  assert.ok(read('scripts/sleep_viewer_pairs.py').toString().includes(r.indexSha256));
  assert.doesNotMatch(raw,/ST7\d|\.edf|sumsSha256|personId|nightId/);
});

test('all six settings reconcile with 22 people, two mirrored presentations and the frozen ranks',async()=>{
  const {report:r}=await readSleepRouting();
  assert.deepEqual([r.people,r.nights,r.epochs,r.retained,r.zeroEnergy,r.tailSeconds],
    [22,44,45446,43209,2237,430]);
  assert.equal(r.sumsChecked,45446*6);
  assert.equal(r.eegValues,45446*6000);
  const expected=[
    ['1to2',0.05,17,19,14,3,5,0],['1to2',0,19,19,16,3,3,0],['1to2',0.2,12,9,8,4,1,9],
    ['2to1',0.05,17,14,13,4,1,4],['2to1',0,19,15,14,5,1,2],['2to1',0.2,12,12,10,2,2,8]
  ];
  assert.equal(r.comparisons.length,expected.length);
  for(const [i,c] of r.comparisons.entries()){
    const p=c.paired;
    assert.deepEqual([c.direction,c.margin,c.personal.correct,c.pooled.correct,
      p.bothCorrect,p.personalOnly,p.pooledOnly,p.neitherCorrect],expected[i]);
    for(const m of [c.personal,c.pooled]){
      assert.equal(m.falseAlarms,m.missedSwaps);
      assert.equal(m.abstainUnchanged,m.abstainSwapped);
      assert.equal(m.abstainUnchanged+m.falseAlarms+m.correct,22);
    }
    assert.ok(Math.abs(c.differencePoints-(expected[i][2]-expected[i][3])*100/22)<5e-10);
    assert.deepEqual(c.intervalPoints,i===0?[-31.818181818,18.181818182]:null);
    if(i<3)assert.deepEqual(c.personal,r.comparisons[i+3].personal);
  }
  assert.deepEqual([r.seed,r.draws],[714522,10000]);
  assert.match(read('scripts/sleep_routing_scores.py').toString(),
    /return \[_points\(totals\[249\]\), _points\(totals\[9749\]\)\]/);
});

test('malformed, reserialized and same-length byte substitutions fail closed',async()=>{
  for(const x of [null,{},Buffer.from(original),'','{','null',' '.repeat(8193)])
    await assert.rejects(readSleepRouting(x),invalid);
  for(const raw of [original.trimEnd(),original.replace('  "attribution"','\t "attribution"'),
    '{"people":22,'+original.slice(1),JSON.stringify(JSON.parse(original))]){
    assert.deepEqual(JSON.parse(raw),JSON.parse(original));
    await assert.rejects(readSleepRouting(raw),changed);
  }
});

test('the plan, sources, population and fixed support cannot be silently substituted',async()=>{
  await reject(
    r=>r.planCommit='0'.repeat(40),r=>r.indexSha256='1'.repeat(64),r=>r.node='v24.0.0',
    r=>r.doi='unrelated',r=>r.license='unknown',r=>r.seed++,r=>r.draws--,
    r=>r.sourcesSha256['scripts/sleep_routing.py']='2'.repeat(64),
    r=>delete r.sourcesSha256['docs/SLEEP-ROUTING-PLAN.md'],r=>r.sourcesSha256.extra='3'.repeat(64),
    r=>r.people=44,r=>r.nights=22,r=>r.tailSeconds+=10,r=>r.lagSamples.reverse(),
    r=>r.eegValues/=2,r=>r.sumsChecked-=6,r=>{r.zeroEnergy--;r.retained++;},r=>r.identifiers=[]
  );
});

test('condition order, exact paired effects and primary-only interval are mandatory',async()=>{
  await reject(
    (_,a)=>a.pop(),(_,a)=>a.push(a[0]),(_,a)=>a.reverse(),(_,a)=>a[2].direction='2to1',
    (_,a)=>a[0].margin=0,(_,a)=>a[3].intervalPoints=a[0].intervalPoints,(_,a)=>a[0].intervalPoints=null,
    (_,a)=>a[0].intervalPoints.reverse(),(_,a)=>a[0].intervalPoints[1]=13.636363636,
    (_,a)=>a[0].differencePoints*=-1,(_,a)=>a[1].differencePoints=1e-9,
    (_,a)=>a[0].personal.correct=17.5,(_,a)=>a[0].personal.correct='17',
    (_,a)=>a[0].pooled.abstainSwapped--,(_,a)=>a[1].paired.neitherCorrect++,
    (_,a)=>{a[0].paired.personalOnly--;a[0].paired.pooledOnly++;},
    (_,a)=>a[0].paired.people=[],(_,a)=>a[3].pooled.selections=[]
  );
});

function swapAbstentionsForErrors(m,n){
  m.abstainUnchanged-=n;m.abstainSwapped-=n;
  m.falseAlarms+=n;m.missedSwaps+=n;
}

test('valid marginal totals cannot hide broken mirrors, non-nested decisions or reversal asymmetry',async()=>{
  await reject(
    // Both presentations still sum to 22, but cease to mirror one another.
    (_,a)=>{a[1].pooled.falseAlarms++;a[1].pooled.abstainUnchanged--;},
    // Widening the margin cannot introduce an incorrect decision.
    (_,a)=>swapAbstentionsForErrors(a[0].pooled,1),
    // A correct decision also cannot appear only after raising the margin.
    (_,a)=>{
      const c=a[4];
      c.pooled.correct-=2;c.pooled.abstainSwapped+=2;c.pooled.abstainUnchanged+=2;
      c.paired.pooledOnly--;c.paired.neitherCorrect++;
      c.paired.bothCorrect--;c.paired.personalOnly++;c.differencePoints=27.272727273;
    },
    // All per-method counts remain valid but more people are jointly
    // correct at 0.05 than at zero for the reverse comparison.
    (_,a)=>Object.assign(a[4].paired,{bothCorrect:12,personalOnly:7,pooledOnly:3,neitherCorrect:0}),
    // Every margin still nests. Only the personal L1 symmetry is broken.
    (_,a)=>swapAbstentionsForErrors(a[3].personal,1)
  );
});
