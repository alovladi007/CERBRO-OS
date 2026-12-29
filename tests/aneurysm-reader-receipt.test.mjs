import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const read=name=>readFileSync(new URL('../'+name,import.meta.url));
const sha=b=>createHash('sha256').update(b).digest('hex');
const evidence=label=>JSON.parse(read('docs/ANEURYSM-READER-'+label+'.json'));

test('The mask comparison receipt binds the method, two reference studies and generated browser controls',()=>{
  const report=evidence('RESULTS'),browser=evidence('BROWSER');
  assert.equal(sha(read('docs/ANEURYSM-READER-RESULTS.json')),
    'e208b44d23d94fa7e89a01f275534816968e151c471be0f9f0511d06ae52b73e');
  assert.equal(report.planSha256,sha(read('docs/ANEURYSM-READER-PLAN.md')));
  assert.equal(report.originalReportSha256,sha(read('docs/ANEURYSM-INDEX-RESULTS.json')));
  assert.equal(report.followupReportSha256,sha(read('docs/ANEURYSM-EXTENSIONS-RESULTS.json')));
  const entries=Object.entries(report.codeSha256).sort(([a],[b])=>a<b?-1:a>b?1:0);
  for (const [path,expected] of entries) assert.equal(sha(read(path)),expected,path);
  assert.equal(sha(JSON.stringify(entries)),report.codeLock);
  assert.equal(browser.status,'passed');
  assert.equal(browser.version,report.versions.chromiumGeneratedOnly);
  assert.equal(browser.fixtureSha256,sha(read('tests/extension-masks-browser.py')));
  assert.equal(browser.readerSha256,sha(read('web/lib/extension-masks.mjs')));
  assert.equal(browser.legacySha256,sha(read('web/lib/lesion-masks.mjs')));
});

test('The preflight stop remains separate from the complete retry and all resource gates',()=>{
  const report=evidence('RESULTS'),a=report.checks,r=evidence('RESOURCES');
  assert.deepEqual(evidence('BLOCKED'),{schema:report.schema,reason:'contents',status:'blocked'});
  assert.equal(report.status,'passed');
  assert.equal(report.verifiedInputs,242);
  assert.equal(a.checkedHeaders,198);
  assert.equal(a.excludedNoUnits,47);
  assert.equal(a.eligible+a.excludedNoUnits,a.checkedHeaders);
  for (const k of ['framedBlocks','matchingFullGrids','matchingOrderedForegrounds'])
    assert.equal(a[k],a.eligible);
  assert.equal(r.parentPeakKiB+r.childPeakKiB,r.sumPeaksKiB);
  assert.equal(r.limitKiB,384*1024);
  assert.ok(r.sumPeaksKiB<r.limitKiB && r.childPeakKiB>0 && r.parentPeakKiB>0);
  assert.ok(r.elapsedSeconds>0 && r.elapsedSeconds<1800);
});
