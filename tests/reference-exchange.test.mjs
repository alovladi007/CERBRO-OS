import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {SCHEMA,newProject,normalize} from '../web/app/js/store.mjs';
import {projectForSync} from '../web/app/js/sync-project.mjs';
import {MAX_CSL_BYTES,previewReferences,importReferences,exportReferences}
  from '../web/lib/reference-exchange.mjs';

const bytes=s=>new TextEncoder().encode(s);
const data=rows=>bytes(JSON.stringify(rows));
const digest=input=>createHash('sha256').update(input).digest('hex');
const csl=(n=1)=>({type:'article-journal',title:'A demonstration of citation number '+n,DOI:'10.5555/sample.'+n});
const native=n=>({source:'PubMed',type:'article',title:csl(n).title,key:'saved-'+n,year:'2020',
  authors:'Lin C, Demo Research Group',url:'https://doi.org/'+csl(n).DOI,doi:csl(n).DOI});
const statuses=report=>report.rows.map(x=>x.status);

test('exact byte fingerprint, sanitized creator and calendar round-trip, backup and sync boundaries',async()=>{
  const p=newProject();
  const item={...csl(),id:'private-local-key',DOI:'https://dx.doi.org/10.5555/SAMPLE.1',
    URL:'https://example.org/file?access=private-token',PMID:911,PMCID:'pmc222',
    author:[{family:'René',given:'Ada','non-dropping-particle':'de'},{literal:'A, B Lab'}],
    editor:[{family:'Hsu',given:'V.',suffix:'Jr.'}],issued:{'date-parts':[[2024,2,29],[2024,3,1]],circa:true},
    'container-title':'Sample journal',volume:4,issue:'3',page:'1–3',
    note:'private-note',abstract:'private-abstract',file:'file:///private-attachment.pdf'};
  const input=bytes(JSON.stringify([item],null,2)+'\n'), sha=digest(input);
  const pending=previewReferences(input,p);
  input.fill(0);
  const plan=await pending;
  assert.equal(plan.fileSha256,sha);
  assert.deepEqual(plan.counts,{total:1,ready:1,duplicate:0,conflict:0,invalid:0,unsupported:0,omittedFields:4});
  assert.equal(p.papers.length,0);
  assert.equal(p.referenceImports,undefined);
  assert.throws(()=>{plan.rows[0].status='duplicate';},TypeError);
  assert.throws(()=>{plan.counts.ready=0;},TypeError);
  assert.doesNotMatch(JSON.stringify(plan),/private-/);
  const receipt=importReferences(p,plan,[1]);
  assert.equal(receipt.fileSha256,sha);
  assert.equal(receipt.imported,1);
  assert.equal(p.papers[0].key,'CSL:'+digest('doi:10.5555/sample.1'));
  assert.equal(p.papers[0].authors,'Ada de René, A, B Lab');
  assert.equal(p.papers[0].year,'2024');
  assert.equal(p.papers[0].journal,'Sample journal');
  assert.equal(p.papers[0].source,'CSL-JSON');
  assert.doesNotMatch(JSON.stringify(p),/private-/);
  const backup=normalize(JSON.parse(JSON.stringify({schema:SCHEMA,activeProjectId:p.id,projects:[p]})));
  assert.deepEqual(backup.projects[0].referenceImports,[receipt]);
  const synced=projectForSync(p);
  assert.equal(synced.referenceImports,undefined);
  assert.deepEqual(synced.papers,p.papers);
  assert.equal(JSON.stringify(synced).includes(sha),false);
  const out=exportReferences(backup.projects[0].papers);
  assert.equal(out.counts.exported,1);
  assert.equal(out.files.length,1);
  const file=out.files[0].json;
  const {note,abstract,file:attachment,...allowed}=item;
  assert.deepEqual(JSON.parse(file),[{...allowed,id:'ref-1',URL:'https://doi.org/10.5555/sample.1',
    DOI:'10.5555/sample.1',PMID:'911',PMCID:'PMC222',volume:'4'}]);
  assert.deepEqual(statuses(await previewReferences(bytes(file),p)),['duplicate']);
  const other=newProject();
  importReferences(other,await previewReferences(bytes(file),other),[1]);
  assert.equal(exportReferences(other.papers).files[0].json,file);
  assert.equal(other.papers[0].key,p.papers[0].key);
});

test('bridges and conflicting identifiers block the entire component without changing saved reviews',async()=>{
  const p=newProject();
  p.papers=[native(1),{...native(2),doi:null,pmid:'1234',url:'https://pubmed.ncbi.nlm.nih.gov/1234/'}];
  p.identified={example:3};
  p.screening={'saved-1':{decision:'include'}};
  const before=structuredClone(p);
  const plan=await previewReferences(data([
    {...csl(1),PMID:1234},csl(1),
    csl(3),{...csl(3),DOI:csl(4).DOI},csl(4),
    csl(5),{...csl(6),DOI:'doi:10.5555/SAMPLE.5'},csl(7)
  ]),p);
  assert.deepEqual(statuses(plan),['conflict','conflict','conflict','conflict','conflict','ready','duplicate','ready']);
  for (const selection of [[1],[7],[6,6],[6,9],[0],[],['6']]) {
    assert.throws(()=>importReferences(p,plan,selection));
    assert.deepEqual(p,before);
  }
  const receipt=importReferences(p,plan,[8]);
  assert.equal(receipt.imported,1);
  assert.equal(receipt.ready,2);
  assert.deepEqual(p.papers.slice(0,2),before.papers);
  assert.equal(p.papers[2].doi,csl(7).DOI);
  for (const key of ['screening','identified','searches']) assert.deepEqual(p[key],before[key]);
  assert.throws(()=>importReferences(p,plan,[6]));
});

test('matches saved resolver URLs, Unicode titles and repeated links, avoids short title collisions',async()=>{
  const p=newProject();
  p.papers=[{...native(1),doi:null},{...native(2),title:'Sur la variabilité des résultats — édition 2'}];
  const generic={type:'dataset',title:'Short',URL:'https://example.org/collection'};
  const plan=await previewReferences(data([
    {...csl(1),title:'Changed title'}, {...generic,title:'SUR LA VARIABILITE\u0301 DES RÉSULTATS édition 2'},
    {...generic,URL:'https://example.org/other'}, {...generic,URL:'https://EXAMPLE.org/other'},
    {...csl(4),title:'Short'},{...csl(5),title:'Short'}
  ]),p);
  assert.deepEqual(statuses(plan),['duplicate','duplicate','ready','duplicate','ready','ready']);
  importReferences(p,plan,[3,5,6]);
  assert.equal(new Set(p.papers.map(x=>x.key)).size,5);
});

test('refuses stale, forged and cross-project imports and orphaned screening histories',async()=>{
  const p=newProject(), input=data([csl(1),csl(2)]);
  const running=previewReferences(input,p);
  p.papers.push(native(9));
  await assert.rejects(running,/changed/);
  const plan=await previewReferences(input,p);
  assert.throws(()=>importReferences(structuredClone(p),plan,[1]));
  assert.throws(()=>importReferences(p,structuredClone(plan),[1]));
  p.papers[0].doi='10.5555/updated';
  assert.throws(()=>importReferences(p,plan,[1]),/changed/);
  assert.equal(p.papers.length,1);
  const next=await previewReferences(input,p);
  const key='CSL:'+digest('doi:'+csl(2).DOI);
  p.screening[key]={decision:'exclude'};
  assert.throws(()=>importReferences(p,next,[1,2]),/older decision/);
  delete p.screening[key];
  p.pairedReview=[{key}];
  assert.throws(()=>importReferences(p,next,[1,2]),/older decision/);
  assert.equal(p.papers.length,1);
  assert.equal(p.referenceImports,undefined);
});

test('strict file parsing rejects duplicate keys, broken encoding, excess depth, size and count',async()=>{
  const p=newProject();
  for (const input of [
    bytes('[{"title":"sample","ti\\u0074le":"again"}]'),bytes('[{"x":[{"k":2,"k":1}]}]'),
    bytes('['.repeat(20)+'0'+']'.repeat(20)), new Uint8Array([0xff]),new Uint8Array(MAX_CSL_BYTES+1),
    data([]),data({papers:[csl()]}),data(Array(1001).fill(0)),
    data([Object.fromEntries(Array.from({length:33},(_,i)=>[i,i]))])
  ]) await assert.rejects(previewReferences(input,p));
  assert.equal(p.papers.length,0);
});

test('reports unsupported, invalid and skipped metadata separately without disclosing hostile content',async()=>{
  const p=newProject();
  const rejected=[
    {title:'<script>bad()</script>'},{title:'=1+1'},{title:'\\input{outside}'},{title:'abc\u202edef'},{title:'bad\nline'},
    {author:[{literal:'Test',family:'Somebody'}]},{author:[{given:'Only'}]},
    {issued:{'date-parts':[[2023,2,29]]}},{issued:{'date-parts':[[2024],[2022]]}},
    {DOI:'../invalid'},{DOI:'10.5555/../oops'},{PMID:'0012'},{PMCID:'1234'},
    {URL:'javascript:bad()'},{URL:'http://example.org/'},{URL:'https://user:pass@example.org/path'},
    {URL:'https://127.0.0.1/'},{URL:'https://x.local/file'},{URL:'file:///data'},
    {URL:'https://example.org/paper#token',DOI:null},{URL:'https://doi.org/10.5555/other'},
    {PMID:123,URL:'https://pubmed.ncbi.nlm.nih.gov/456/'},
    {PMCID:'PMC123',URL:'https://pmc.ncbi.nlm.nih.gov/articles/PMC456/'},
    {constructor:{}},JSON.parse('{"__proto__":{"exposed":true}}')
  ].map(entry=>({...csl(),...entry}));
  const plan=await previewReferences(data([...rejected,null,{type:'motion_picture'},
    {...csl(),author:[{literal:'Team',other:'ignored'}],annote:'ignored'}]),p);
  assert.equal(plan.counts.invalid,rejected.length+1);
  assert.equal(plan.counts.unsupported,1);
  assert.equal(plan.counts.ready,1);
  assert.equal(plan.counts.omittedFields,2);
  assert.doesNotMatch(JSON.stringify(plan),/bad\(\)|ignored|user:pass|exposed/);
  importReferences(p,plan,[plan.rows.length]);
  assert.equal({}.exposed,undefined);
  assert.doesNotMatch(JSON.stringify(p),/ignored|exposed/);
});

test('export projects only citations, counts trial exclusions and invalid metadata, preserves literal bylines',async()=>{
  const p=newProject();
  importReferences(p,await previewReferences(data([{...csl(),type:'book',issued:{literal:'in press'}}]),p),[1]);
  p.papers[0].extra.csl.note='private-note';
  const changed={...p.papers[0],authors:'Changed byline'};
  const out=exportReferences([...p.papers,changed,
    {...native(2),savedFrom:'private-search',extra:{screening:'private-decision'}},
    {...native(3),type:'preprint'},{...native(4),type:'trial'},{...native(5),url:'https://unsafe.local'}]);
  assert.deepEqual(out.counts,{total:6,exported:3,unsupported:1,invalid:2,literalBylines:2,omittedFields:1});
  const json=out.files[0].json;
  const [book,article,preprint]=JSON.parse(json);
  assert.deepEqual(book.issued,{literal:'in press'});
  assert.deepEqual(article.author,[{literal:native(2).authors}]);
  assert.equal(article.type,'article-journal');
  assert.equal(preprint.genre,'Preprint');
  assert.doesNotMatch(json,/private-|saved-|savedFrom|Changed byline/);
  const other=newProject();
  importReferences(other,await previewReferences(bytes(json),other),[1,2,3]);
  assert.equal(exportReferences(other.papers).files[0].json,json);
  assert.equal(exportReferences([]).files.length,0);
});

test('exports bounded parts with unique neutral IDs when count or size crosses the import limit',()=>{
  for (const [length,authors,parts] of [[1001,'Sample',[1000,1]],[280,'漢'.repeat(3000),null]]) {
    const {files,counts}=exportReferences(Array.from({length},(_,i)=>({...native(i),authors})));
    assert.equal(counts.exported,length);
    assert.equal(files.length,2);
    if (parts) assert.deepEqual(files.map(f=>f.records),parts);
    let index=0;
    for (const file of files) {
      assert.ok(bytes(file.json).length<=MAX_CSL_BYTES);
      const records=JSON.parse(file.json);
      assert.equal(records.length,file.records);
      for (const r of records) assert.equal(r.id,'ref-'+(++index));
    }
    assert.equal(index,length);
  }
});
