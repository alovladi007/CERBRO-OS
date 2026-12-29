import { store } from '../store.mjs';
import { pageHead, download, logRun } from '../ui.mjs';
import { searchTrials } from '../sources.mjs';
import { parseCSV } from '../../../lib/csv.mjs';
import { pairedScreen, eventEffects, benefitIntervals, mutationLandscape, includedAppraisals, poolAppraisals } from '../../../lib/research-tools.mjs';

function exportJSON(name,data) { download(name,JSON.stringify(data,null,2)); }
function output(main) { return main.querySelector('[role=status]'); }

export function oncology(main) {
  main.innerHTML = pageHead('Oncology','Biomarker trial finder','Search public trial records and export a dated research brief for discussion.') +
    '<form><label>Tumour type<input name="tumour" required></label><label>Biomarker or alteration<input name="marker" required></label><button>Find trials</button></form><button data-save disabled>Export tumour-board research brief</button><p role="status"></p><ol></ol>';
  const form=main.querySelector('form'), save=main.querySelector('[data-save]'), list=main.querySelector('ol');
  let version=0, brief;
  function reset() { version++; brief=null; save.disabled=true; list.replaceChildren(); output(main).textContent=''; }
  form.oninput=reset;
  form.onsubmit=async e => {
    e.preventDefault(); reset(); const ticket=version, projectId=store.project.id;
    const tumour=form.elements.tumour.value.trim(), marker=form.elements.marker.value.trim();
    if (!tumour || !marker) return;
    const query=[tumour,marker].map(v=>'('+v+')').join(' AND ');
    output(main).textContent='Searching ClinicalTrials.gov…';
    try {
      const found=await searchTrials(query,{pageSize:50});
      if(ticket!==version) return;
      const records=found.records.filter(r => /^NCT\d{8}$/.test(r.extra.nct));
      const date=new Date().toISOString();
      brief=['# Tumour-board research brief',tumour+' | '+marker,date,'Query: '+query,
        records.length+' of '+found.total+' search results shown. Verify eligibility and recruiting sites in each source record.',found.link,
        ...records.map(r=>[r.extra.nct+' — '+r.title,r.journal,r.authors,r.url].join('\n'))].join('\n\n');
      for(const r of records) {
        const li=document.createElement('li'), a=document.createElement('a');
        a.href=r.url; a.textContent=r.extra.nct+' — '+r.title;
        li.append(a,' · '+r.journal); list.append(li);
      }
      output(main).textContent=records.length+' of '+found.total+' results. Keyword matches require eligibility review.';
      save.disabled=false;
      await logRun('biomarker-trial-finder',{query,pageSize:50},{retrievedAt:date,total:found.total,ids:records.map(r=>r.extra.nct)},{methodVersion:'clinicaltrials-keyword-v1',projectId});
    } catch(error) { if(ticket===version) output(main).textContent=error.message; }
  };
  save.onclick=()=>{if(brief) download('tumour-board-brief.md',brief,'text/markdown');};
}

export function review(main) {
  const project=store.project;
  main.innerHTML=pageHead('Evidence','Paired screening and extraction','Enter two independently collected decisions for a saved publication. Resolve disagreements and document extraction and bias judgments.', '<a class="btn primary" href="#paired-review/assignments">Independent assignments</a>')+
    '<a href="#journal-club">Appraise included studies and prepare synthesis</a><label>Saved publication<select data-paper></select></label><form></form><p role="status"></p><button data-save>Export review ledger</button><label>Reviewer slot<select data-slot><option value="first">Reviewer 1</option><option value="second">Reviewer 2</option></select></label><button data-ballot>Export decisions for this slot</button><label>Import independent ballot into selected slot<input type="file" data-import accept=".json"></label>';
  const picker=main.querySelector('[data-paper]'), form=main.querySelector('form');
  project.papers.forEach(p=>picker.add(new Option(p.title,p.key)));
  const records=()=>store.project.pairedReview || [];
  const choices='<option value="">Pending</option><option>include</option><option>exclude</option>';
  function redraw() {
    if(!picker.value) { form.replaceChildren(); output(main).textContent='Save publications from Evidence search first.'; return; }
    const item=records().find(r=>r.key===picker.value)||{};
    form.innerHTML=['first','second','resolution'].map((k,i)=>'<label>'+['Reviewer 1 decision','Reviewer 2 decision','Adjudicated decision'][i]+'<select name="'+k+'">'+choices+'</select></label>').join('')+
      ['reason','extraction','bias','certainty'].map((k,i)=>'<label>'+['Adjudication rationale','Outcome and extracted result','Risk-of-bias judgment and rationale','Certainty judgment and rationale'][i]+'<textarea name="'+k+'"></textarea></label>').join('')+'<button>Save record</button>';
    for(const [key,value] of Object.entries(item)) if(form.elements.namedItem(key)) form.elements.namedItem(key).value=value;
    const s=pairedScreen(records());
    output(main).textContent=s.paired+' paired · '+s.conflicts+' initial disagreements · Cohen’s κ '+(s.kappa===null?'undefined':s.kappa.toFixed(3));
  }
  picker.onchange=redraw; redraw();
  form.onsubmit=async e=>{
    e.preventDefault(); const row={key:picker.value,...Object.fromEntries(new FormData(form))};
    if(row.resolution && (!row.first || !row.second || row.first===row.second || !row.reason.trim())) {
      output(main).textContent='Adjudication requires two conflicting decisions and a rationale.'; return;
    }
    output(main).textContent='Saving…';
    const saved=await store.update(p=>{p.pairedReview=[...(p.pairedReview||[]).filter(x=>x.key!==row.key),row];}); redraw();
    if(saved) { const snapshot=records(); await logRun('paired-screening-agreement',snapshot,pairedScreen(snapshot),{fingerprintOnly:true,methodVersion:'cohen-kappa-v1',projectId:project.id}); }
    output(main).textContent += saved ? ' · Saved locally' : ' · Local save failed; export the ledger.';
  };
  const slot=main.querySelector('[data-slot]');
  main.querySelector('[data-ballot]').onclick=()=>exportJSON('screening-ballot.json',{
    schema:'screening-ballot-v1', votes:records().filter(r=>r[slot.value]).map(r=>({key:r.key,decision:r[slot.value]}))
  });
  main.querySelector('[data-import]').onchange=async event=>{
    const file=event.target.files[0], target=slot.value; event.target.value='';
    if(!file)return;
    try {
      if(file.size>2000000)throw Error('Ballot exceeds 2 MB.');
      const ballot=JSON.parse(await file.text());
      if(store.project.id!==project.id || !main.contains(picker))return;
      if(ballot.schema!=='screening-ballot-v1'||!Array.isArray(ballot.votes)||!ballot.votes.length)throw Error('Expected an independent screening ballot.');
      const known=new Set(project.papers.map(p=>p.key)), votes=new Map();
      for(const {key,decision} of ballot.votes){
        if(!known.has(key)||votes.has(key)||!['include','exclude'].includes(decision))throw Error('Unknown, duplicate, or invalid vote. Check that both reviewers used the same publications.');
        votes.set(key,decision);
      }
      if(records().some(r=>votes.has(r.key)&&r[target]&&r[target]!==votes.get(r.key)))throw Error('Imported votes conflict with existing entries in this slot.');
      const saved=await store.update(p=>{
        const rows=new Map((p.pairedReview||[]).map(r=>[r.key,r]));
        for(const [key,decision] of votes)rows.set(key,{...rows.get(key),key,[target]:decision});
        p.pairedReview=[...rows.values()];
      });
      redraw();
      if(saved) { const snapshot=records(); await logRun('paired-screening-agreement',snapshot,pairedScreen(snapshot),{fingerprintOnly:true,methodVersion:'cohen-kappa-v1',projectId:project.id}); }
      output(main).textContent+=saved?' · Ballot imported':' · Local save failed; export the ledger.';
    }catch(error){output(main).textContent=error.message;}
  };
  main.querySelector('[data-save]').onclick=async()=>{
    const rows=records(), agreement=pairedScreen(rows);
    exportJSON('paired-review.json',{project:project.name,agreement,records:rows.map(r=>({...r,title:project.papers.find(p=>p.key===r.key)?.title}))});
  };
}

export function journal(main) {
  main.innerHTML=pageHead('Evidence','Journal-club appraisal','Compare adverse-event risks at the same follow-up time and export your appraisal.')+
    '<label>Included publication<select data-included></select></label><p data-judgments></p><form><label>Study citation<input name="citation" required></label>'+['Intervention events','Intervention participants','Control events','Control participants'].map((l,i)=>'<label>'+l+'<input type="number" name="n'+i+'" min="0" step="1" required></label>').join('')+
    '<label>Outcome and follow-up<input name="outcome" required></label><label>Bias, applicability, and discussion notes<textarea name="notes"></textarea></label><button>Calculate effects</button></form><pre role="status"></pre><button data-save disabled>Export appraisal</button><button data-link disabled>Save appraisal to study</button><fieldset data-pool><legend>Select independent studies with comparable interventions, populations, outcome and follow-up</legend></fieldset><button data-synthesize>Pool selected risk differences</button><pre data-summary></pre><button data-report disabled>Export synthesis and source records</button>';
  const form=main.querySelector('form'),save=main.querySelector('[data-save]'); let appraisal;
  const picker=main.querySelector('[data-included]'), link=main.querySelector('[data-link]'), report=main.querySelector('[data-report]');
  const pool=main.querySelector('[data-pool]'), summary=main.querySelector('[data-summary]');
  const entries=()=>includedAppraisals(store.project);
  let synthesis;
  picker.add(new Option('Standalone appraisal',''));
  entries().forEach(({paper})=>picker.add(new Option(paper.title,paper.key)));
  picker.onchange=()=>{
    form.reset(); form.oninput();
    const item=entries().find(i=>i.paper.key===picker.value);
    const notes=main.querySelector('[data-judgments]');
    notes.textContent='';
    if(!item)return;
    form.elements.citation.value=item.paper.title;
    for(const [key,value] of Object.entries(item.appraisal||{})) if(form.elements.namedItem(key))form.elements.namedItem(key).value=value;
    notes.textContent=[item.review.extraction,item.review.bias,item.review.certainty].filter(Boolean).join(' · ');
  };
  function resetPool(){synthesis=null;report.disabled=true;summary.textContent='';}
  function refreshPool(){
    resetPool();pool.querySelectorAll('label').forEach(l=>l.remove());
    for(const item of entries().filter(i=>i.appraisal)){
      const label=document.createElement('label'),box=document.createElement('input');
      box.type='checkbox';box.value=item.paper.key;box.onchange=resetPool;
      label.append(box,item.paper.title+' — '+item.appraisal.outcome);pool.append(label);
    }
  }
  refreshPool();
  link.onclick=async()=>{
    if(!appraisal || !picker.value)return;
    const row={...appraisal,key:picker.value};
    const saved=await store.update(p=>{p.journalRecords=[...(p.journalRecords||[]).filter(x=>x.key!==row.key),row];});
    refreshPool(); output(main).textContent+=saved?' · Saved to study':' · Local save failed; export appraisal.';
  };
  main.querySelector('[data-synthesize]').onclick=async()=>{
    resetPool();
    try{
      const keys=new Set([...pool.querySelectorAll('input:checked')].map(i=>i.value));
      const selected=entries().filter(i=>keys.has(i.paper.key));
      synthesis=poolAppraisals(selected);
      const a=synthesis.analysis;
      summary.textContent='Common-effect risk difference: '+(100*a.estimate).toFixed(2)+' percentage points (95% CI '+(100*a.lower).toFixed(2)+' to '+(100*a.upper).toFixed(2)+').';
      report.disabled=false;
      await logRun('journal-synthesis',selected,a,{fingerprintOnly:true,methodVersion:'common-effect-risk-difference-v1'});
    }catch(error){summary.textContent=error.message;}
  };
  report.onclick=()=>{if(synthesis)exportJSON('review-synthesis.json',synthesis);};
  form.oninput=()=>{link.disabled=true;save.disabled=true; appraisal=null; output(main).textContent='';};
  form.onsubmit=async e=>{e.preventDefault(); try {
    const input=Object.fromEntries(new FormData(form)), effects=eventEffects(...[0,1,2,3].map(i=>Number(input['n'+i])));
    appraisal={...input,effects}; output(main).textContent='Absolute risk difference: '+(100*effects.difference).toFixed(2)+' percentage points\nRisk ratio: '+(effects.riskRatio?.toFixed(3)??'undefined')+'\nNumber needed: '+(effects.numberNeeded??'undefined')+' ('+effects.direction+')'; save.disabled=false; link.disabled=!picker.value;
    await logRun('journal-appraisal',input,effects,{fingerprintOnly:true,methodVersion:'event-effects-v1'});
  } catch(error) {output(main).textContent=error.message;save.disabled=true;}};
  save.onclick=()=>exportJSON('journal-appraisal.json',appraisal);
}

export function ml(main) {
  main.innerHTML=pageHead('Machine learning','Decision-curve uncertainty','Supply held-out predictions, one row per independent participant. Intervals describe model net benefit at each threshold.')+
    '<label>CSV with outcome,risk columns<textarea rows="8"></textarea></label><button data-run>Estimate intervals</button><p role="status"></p><table></table><button data-save disabled>Export intervals</button>';
  const field=main.querySelector('textarea'),save=main.querySelector('[data-save]'),table=main.querySelector('table');
  let result;
  field.oninput=()=>{save.disabled=true;table.replaceChildren();output(main).textContent='';};
  main.querySelector('[data-run]').onclick=async()=>{
    field.oninput();
    try {
      const {headers,rows}=parseCSV(field.value);
      const a=headers.indexOf('outcome'), b=headers.indexOf('risk');
      if(a<0||b<0||rows.some(r=>!r[a]||!r[b])) throw Error('Include complete outcome and risk columns.');
      if(rows.length>5000) throw Error('This browser analysis supports up to 5,000 participants.');
      const thresholds=[.05,.1,.2,.3,.5];
      result=benefitIntervals(rows.map(r=>Number(r[a])),rows.map(r=>Number(r[b])),thresholds);
      table.innerHTML='<thead><tr><th>Threshold</th><th>Net benefit</th><th>Lower 95%</th><th>Upper 95%</th></tr></thead><tbody>'+result.map(r=>'<tr>'+[r.threshold,r.model,r.lower,r.upper].map(v=>'<td>'+v.toFixed(4)+'</td>').join('')+'</tr>').join('')+'</tbody>';
      output(main).textContent='500 paired participant bootstrap replicates; pointwise percentile intervals, seed 42. Model predictions held fixed.';
      save.disabled=false;
      await logRun('decision-curve-uncertainty',{rows,headers,thresholds,repetitions:500,seed:42},result,{fingerprintOnly:true,methodVersion:'participant-percentile-bootstrap-v1'});
    } catch(error){output(main).textContent=error.message;}
  };
  save.onclick=()=>exportJSON('net-benefit-intervals.json',{method:'paired percentile bootstrap',repetitions:500,seed:42,rows:result});
}

export function landscape(main) {
  main.innerHTML=pageHead('Oncology','MAF mutation landscape','Inspect reported gene alterations across samples. All classifications in the file are included.')+
    '<label>Tab-delimited MAF<input type="file"></label><p role="status"></p><div style="overflow:auto"><table></table></div><button disabled>Export complete matrix</button><section data-protein hidden><label>Protein positions by gene and transcript<select></select></label><p data-caption></p><canvas width="800" height="210" style="max-width:100%" aria-label="Distinct samples at each observed protein position"></canvas><details><summary>Position counts</summary><pre></pre></details></section>';
  const field=main.querySelector('input'), table=main.querySelector('table'), save=main.querySelector('button');
  const panel=main.querySelector('[data-protein]'), picker=panel.querySelector('select'), plot=panel.querySelector('canvas');
  let matrix,revision=0;
  function drawProtein() {
    const group=matrix.proteinGroups[Number(picker.value)];
    if(!group)return;
    const sites=group.sites, last=sites.at(-1).position;
    const peak=sites.reduce((n,s)=>Math.max(n,s.sampleCount),0);
    panel.querySelector('[data-caption]').textContent='Horizontal: residues 1–'+last+' (observed span). Vertical: distinct samples, 0–'+peak+'.';
    panel.querySelector('pre').textContent=['Residue   Samples',...sites.map(s=>s.position+'   '+s.sampleCount)].join('\n');
    const ctx=plot.getContext('2d');
    ctx.clearRect(0,0,plot.width,plot.height);ctx.strokeStyle='#718096';
    ctx.beginPath();ctx.moveTo(20,185);ctx.lineTo(780,185);ctx.stroke();
    for(const site of sites){
      const x=20+760*(site.position-1)/Math.max(last-1,1),y=185-160*site.sampleCount/peak;
      ctx.strokeStyle='#317bad';ctx.fillStyle='#317bad';ctx.beginPath();ctx.moveTo(x,185);ctx.lineTo(x,y);ctx.stroke();
      ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.fill();
    }
  }
  picker.onchange=drawProtein;
  field.onchange=async()=>{
    const ticket=++revision,file=field.files[0],projectId=store.project.id;
    panel.hidden=true;picker.replaceChildren();table.replaceChildren(); save.disabled=true;output(main).textContent='';
    if(!file)return;
    try {
      if(file.size>16000000) throw Error('Select a MAF smaller than 16 MB.');
      const text=await file.text(); if(ticket!==revision)return;
      matrix=mutationLandscape(text);
      const samples=matrix.samples.slice(0,30), genes=matrix.genes.slice(0,25);
      const header=table.insertRow();
      for(const name of ['Gene',...samples])header.insertCell().textContent=name;
      for(const g of genes) {
        const row=table.insertRow();row.insertCell().textContent=g.gene;
        for(const sample of samples) {
          const cell=row.insertCell(),types=Object.hasOwn(g.calls,sample)?g.calls[sample]:[];
          cell.textContent=types.length?'●':'—'; cell.title=types.join(', ')||'No call in file';
          cell.setAttribute('aria-label',sample+': '+cell.title);
        }
      }
      output(main).textContent=genes.length+' of '+matrix.genes.length+' genes; '+samples.length+' of '+matrix.samples.length+' observed samples displayed. A missing call does not establish wild-type status.';
      matrix.proteinGroups.forEach((g,i)=>picker.add(new Option(g.gene+' / '+g.transcript,String(i))));
      if(matrix.proteinGroups.length){panel.hidden=false;drawProtein();}
      output(main).textContent+=' '+matrix.unmappedRows+' rows omitted from protein plots (requires Transcript_ID and a single Protein_position).';
      save.disabled=false;
      await logRun('mutation-landscape',text,{samples:matrix.samples.length,genes:matrix.genes.length,proteinGroups:matrix.proteinGroups.length,unmappedRows:matrix.unmappedRows},{fingerprintOnly:true,methodVersion:'maf-observed-calls-v1',resultData:matrix,projectId});
    }catch(error){if(ticket===revision)output(main).textContent=error.message;}
  };
  save.onclick=()=>exportJSON('mutation-landscape.json',matrix);
}
