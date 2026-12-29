import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { havePins, parseTree, rehearse, shellPaths, verifyDirectory } from '../scripts/static-rollback.mjs';

test('Static tree parser rejects links, path aliases and files outside the budget',()=>{
  const oid='a'.repeat(40);
  const row=(path,size=23,mode='100644')=>mode+' blob '+oid+' '+size+'\t'+path+'\0';
  assert.deepEqual(parseTree(row('app/index.html')),[{oid,size:23,path:'app/index.html'}]);
  for (const raw of ['',row('../escape'),row('/absolute'),row('app//x'),row('app/./x'),row('.git/config'),
    row('index.html',0,'120000'),row('X')+row('x'),row('web\\test'),row('app/x',17*1024**2),
    row('a',16*1024**2)+row('b',16*1024**2)+row('c'),row('x').repeat(513)])
    assert.throws(()=>parseTree(raw));
});

test('Shell parser rejects unsupported paths, API URLs, duplicates and missing definitions',()=>{
  const parse=urls=>shellPaths('const SHELL = '+JSON.stringify(urls)+';');
  assert.deepEqual([...parse(['/app/','/app/index.html'])],['app/','app/index.html']);
  for (const urls of [[],['/api/sync/status'],['/x','/x'],['/../escape'],['//example.com/app/'],
    ['https://another.invalid'],['/app/index.html?x']]) assert.throws(()=>parse(urls));
  assert.throws(()=>shellPaths(''));
});

test('Directory checks detect removed and altered assets, extras and symlink substitutions',t=>{
  const folder=mkdtempSync(join(tmpdir(),'cerebro-rollback-test-'));
  t.after(()=>rmSync(folder,{force:true,recursive:true}));
  const expected=new Map([['index.html',createHash('sha256').update('original').digest('hex')]]);
  const verify=()=>verifyDirectory(folder,expected);
  const file=join(folder,'index.html'), extra=join(folder,'candidate.html');
  assert.throws(verify,/Incomplete/);
  writeFileSync(file,'original');
  verify();
  writeFileSync(file,'changed');
  assert.throws(verify,/changed/);
  writeFileSync(file,'original');
  writeFileSync(extra,'stale');
  assert.throws(verify,/unexpected/);
  unlinkSync(file);
  unlinkSync(extra);
  symlinkSync('elsewhere',file);
  assert.throws(verify,/linked/);
});

const full=process.env.CEREBRO_STATIC_REHEARSAL==='1';
test('Both approved snapshots promote and roll back with the expected migration warnings',
  {skip:full ? false : 'Set CEREBRO_STATIC_REHEARSAL=1 with both local snapshots'},async()=>{
    const treesOnly=!havePins();
    if (treesOnly) assert.ok(havePins(true),'Historical web trees are absent locally');
    const r=await rehearse({treesOnly});
    assert.equal(r.staticRestore,'matched');
    assert.equal(r.migrationReview,'required');
    assert.equal(r.previous.files,219);
    assert.equal(r.candidate.files,257);
    assert.equal(r.previous.modules,174);
    assert.equal(r.candidate.modules,212);
    assert.equal(r.delta.sharedShellUrlsWithChangedBytes,19);
    assert.deepEqual(r.scenarios.map(v=>v.scope),['/','/CERBRO-OS/web/']);
    for (const result of r.scenarios) {
      assert.deepEqual(result.start,result.restored);
      assert.equal(result.start.offlineHits,187);
      assert.equal(result.updated.offlineHits,225);
      assert.equal(result.updated.maxBatch,8);
      assert.deepEqual(result.updateInterrupted,{partialUrls:224,priorOfflineHits:187});
      assert.deepEqual(result.restoreInterrupted,{partialUrls:0,priorOfflineHits:225});
      for (const test of [result.staleUpdate,result.staleRollback])
        assert.deepEqual(test,{skipWaitingRequested:true,wrongDigests:1});
      assert.equal(result.mixedGeneration.addedRouteOfflineMiss,true);
      assert.equal(result.removedRoute.oldWorkerWhileOnline,404);
      assert.equal(result.removedRoute.oldWorkerWhileOffline,200);
      assert.equal(result.unrelatedCachesPreserved,true);
    }
  });
