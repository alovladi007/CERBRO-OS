import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { refreshShell, shellInventory, withIntegrity } from '../scripts/shell-integrity.mjs';
import { shellPaths } from '../scripts/static-rollback.mjs';

const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const source=readFileSync(new URL('../web/sw.js',import.meta.url),'utf8');
const declaration=source.match(/const SHELL = \[[\s\S]*?\];/)[0];
const prefix="// minimal worker for offline inventory tests\n"+declaration+"\n";
const suffix="\n// unchanged lifecycle\n";
const marked=prefix+'// BEGIN GENERATED SHELL DIGESTS · scripts/shell-integrity.mjs\n'+
  '// END GENERATED SHELL DIGESTS'+suffix;

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'cerebro-shell-generation-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for (const url of shellPaths(marked)) {
    const file=join(root,url.endsWith('/') ? url+'index.html' : url);
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,Buffer.from([0,255,13,10]));
  }
  const file=join(root,'sw.js');
  writeFileSync(file,marked);
  return {root,file,read:()=>readFileSync(file,'utf8')};
}

test('shell map hashes exact file bytes and is a deterministic, marked, read-only check by default',t=>{
  const {root,read}=fixture(t);
  assert.throws(()=>refreshShell(false,root),/Regenerate/);
  assert.equal(read(),marked);
  const current=refreshShell(true,root);
  const generated=read();
  assert.ok(generated.startsWith(prefix) && generated.endsWith(suffix));
  assert.equal(refreshShell(false,root),current);
  assert.equal(refreshShell(true,root),current);
  assert.ok(read()===generated);
  const {map,bytes}=shellInventory(generated,root);
  assert.deepEqual(map['/app/'],map['/app/index.html']);
  assert.deepEqual(map['/app/'],[4,digest(Buffer.from([0,255,13,10]))]);
  assert.equal(current,digest(JSON.stringify(map)));
  assert.equal(bytes,Object.keys(map).length*4);
  assert.deepEqual(Object.keys(map),Object.keys(map).sort());
  writeFileSync(join(root,'app/index.html'),Buffer.from([0,255,10,13]));
  assert.throws(()=>refreshShell(false,root),/Regenerate/);
  assert.ok(read()===generated);
  assert.notEqual(refreshShell(true,root),current);
});

test('shell generation rejects ambiguous boundaries, extra URLs, duplicates, omissions and path aliases',t=>{
  const {root}=fixture(t);
  for (const bad of [marked+marked,marked.replace('BEGIN',''),marked.replace('END',''),marked+declaration])
    assert.throws(()=>withIntegrity(bad,root),/Expected/);
  const insert=url=>marked.replace('const SHELL = [','const SHELL = ['+JSON.stringify(url)+',');
  for (const path of ['/app/','/APP/','/api/users','/app/js/../js/main.mjs','//remote.invalid/lib/a.mjs',
    '/app/?key=private','/vendor/model.bin','/sw.js',null]) assert.throws(()=>withIntegrity(insert(path),root));
  writeFileSync(join(root,'lib/unlisted-module.mjs'),'export {};');
  assert.throws(()=>withIntegrity(marked,root),/unlisted-module\.mjs/);
});

test('symlinks, empty files and oversize bodies never produce a replacement worker',t=>{
  const {root,read}=fixture(t);
  const body=join(root,'app/js/main.mjs');
  for (const size of [0,2*1024**2+1]) {
    writeFileSync(body,Buffer.alloc(size));
    assert.throws(()=>refreshShell(true,root),/asset/);
  }
  rmSync(body);
  symlinkSync('boot.mjs',body);
  assert.throws(()=>refreshShell(true,root),/Symlink/);
  assert.equal(read(),marked);
});
