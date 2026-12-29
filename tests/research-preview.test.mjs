import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evidence as eeg} from '../web/lib/eeg-reliability-evidence.mjs';
import {telemetry} from '../web/lib/sleep-telemetry-evidence.mjs';
import {CONNECTOME_CONTRASTS as contrasts} from '../web/lib/connectome-contrasts-evidence.mjs';

const web=path=>readFileSync(new URL('../web/'+path,import.meta.url),'utf8');
const page=web('index.html');

test('research entry points use exactly the study denominators, scopes and lazy routes',()=>{
  const cards=page.split('<div class="study-cards">')[1].split('</section>')[0];
  const routes=web('app/js/views/research-labs.mjs');
  const rows=[...cards.matchAll(/<article class="study-card"[\s\S]*?<\/article>/g)].map(x=>x[0]);
  const records=[
    ['signal-audit',eeg.totals.files,'recordings',eeg.totals.participants],
    ['sleep-transitions',telemetry.nights,'test nights',telemetry.people],
    ['connectome-contrasts',contrasts.coverage.totals.people,'participants',contrasts.coverage.totals.sessions],
  ];
  assert.equal(rows.length,records.length);
  records.forEach(([route,value,unit,second],i)=>{
    assert.ok(rows[i].includes('<b>'+value.toLocaleString('en-US')+'</b><span>'+unit+'</span>'));
    assert.ok(rows[i].includes('<p class="study-detail">'+second+' '));
    assert.ok(rows[i].includes('href="./app/#research-labs/'+route+'"'));
    assert.ok(routes.includes("'"+route+"': async "));
  });
  assert.ok(page.includes('href="./app/#overview/plan"'));
  assert.ok(page.includes('id="pricing"'),'preserve old bookmarks');
  assert.ok(web('app/js/preload.mjs').includes('"overview/plan":'));
});

test('preview links avoid invented billing and draft reporting endpoints',()=>{
  for(const file of ['index','terms','privacy','security','404']){
    const s=web(file+'.html');
    assert.doesNotMatch(s,/cerebro-os\.example|\[DATE\]|\[Legal entity|\[jurisdiction\]|data-billing|data-monthly|\$290?/);
    assert.ok(s.includes('#studies">Studies</a>'));
    assert.ok(s.includes('href="./security.html#disclosure"'));
    if(['terms','privacy','security'].includes(file)) assert.ok(s.includes('data-release="draft"'));
  }
  assert.ok(web('security.html').includes('id="disclosure"'));
  assert.doesNotMatch(web('.well-known/security.txt'),/^Contact:|\.example/m);
  assert.doesNotMatch(web('assets/js/site.mjs'),/initBilling|data-annual/);
});

test('only the dedicated project route preloads the evidence behind study selection',()=>{
  const js=web('app/js/preload.mjs');
  const keys=JSON.parse(js.split('const ROUTES = ')[1].split(';\n')[0]);
  assert.ok(keys['overview/plan'].some(x=>x.endsWith('/study-inventory.mjs')));
  assert.ok(!keys.overview.some(x=>x.includes('-evidence.mjs')));
  assert.ok(!keys['research-labs'].some(x=>x.includes('-evidence.mjs')));
});
