import { $, esc, download, logRun, metric, table, notice } from '../../ui.mjs';
import { store } from '../../store.mjs';
import { TABLE_LIMIT, METHODS, RECIPE_VERSION } from '../../../../lib/table-replay.mjs';

const explanations={
  paired:'X is the first measurement and Y is the second. The estimate is the mean of Y minus X within people.',
  welch:'X is a group indicator coded 0 or 1. The estimate is the mean Y for group 1 minus that for group 0.',
  pearson:'X and Y are continuous measurements. The estimate is Pearson’s correlation with a Fisher transformation interval.',
  slope:'X is a predictor and Y is an outcome. The estimate is the fitted change in Y for a one-unit increase in X.'
};
const col=(name,label)=>'<label class="field">'+label+'<select id="tr-'+name+'"></select></label>';
const display=value=>Number(value.toPrecision(6)).toString();
const resultView=report=>{
  const {plan}=report.recipe,{counts,estimate}=report.result;
  return '<h3>'+esc(METHODS[plan.method])+'</h3><div class="metrics">'+
    metric('Complete people',String(counts.used),counts.dropped+' omitted')+
    metric('Estimate',display(estimate.value),'95% interval '+estimate.interval95.map(display).join(' to '))+
    metric('Two-sided p',display(estimate.p),display(estimate.df)+' degrees of freedom')+
    (estimate.rSquared!==undefined?metric('R²',display(estimate.rSquared)):'')+'</div>'+
    table(['Missing-data audit','Rows'],[['Missing X',counts.missingX],['Missing Y',counts.missingY],
      ['Missing both',counts.both],['Excluded at least once',counts.dropped],['Analyzed',counts.used],
      ...(plan.method==='welch'?[['Group 0',counts.group0],['Group 1',counts.group1]]:[])],{numeric:[1]})+
    '<p class="muted">Report fingerprint <code class="review-digest">'+report.sha256+'</code></p>';
};

export function render(main) {
  const pid=store.project.id;
  const previous=store.project.runs.filter(run=>run.tool==='table-replay'&&run.methodVersion===RECIPE_VERSION&&run.input?.schema===RECIPE_VERSION);
  main.innerHTML='<div class="stack" id="tr-root"><section class="card"><h2>Reproducible table analysis</h2>'+
    '<p>Freeze your method before computing the result. A colleague can check it against the same source file without receiving your data through the app.</p>'+
    notice('Use one row per independent person and pseudonymous participant codes. Do not load direct identifiers. The file stays in a local worker. A report contains aggregate estimates, counts, column positions and linkable fingerprints.')+
    '<div class="actions"><label class="field">Local CSV or TSV · 4 MiB maximum<input type="file" id="tr-file" accept=".csv,.tsv,text/csv,text/tab-separated-values"></label>'+
    '<button type="button" id="tr-clear" class="btn">Clear local data</button></div>'+
    '<p id="tr-status" role="status" aria-live="polite">Select a table with a header and at least three columns.</p></section>'+
    '<section class="card" id="tr-design" hidden><h2>Analysis plan</h2><p id="tr-size"></p>'+
    '<div class="grid2"><label class="field">Method<select id="tr-method">'+Object.entries(METHODS).map(([k,v])=>'<option value="'+k+'">'+esc(v)+'</option>').join('')+'</select></label>'+
    '<label class="field">Missing measurements<select id="tr-missing"><option value="stop">Stop if any selected measurement is missing</option><option value="complete">Use complete rows and report exclusions</option></select></label></div>'+
    '<div class="grid3">'+col('id','Unique person code')+col('x','X column')+col('y','Y column')+'</div><p id="tr-guide"></p>'+
    '<p class="small muted">Empty, NA, N/A, null and a single dot indicate missing values. Other nonnumeric measurements stop the analysis. Minimum five people per comparison group. Complete cases can be unrepresentative. Check independence and model assumptions separately.</p>'+
    '<div class="actions"><button class="btn primary" id="tr-freeze">Freeze settings</button><button class="btn" id="tr-recipe" disabled>Export recipe</button>'+
    '<button class="btn" id="tr-run" disabled>Calculate</button></div><div id="tr-plan"></div>'+
    '<h3>Reproduce an existing analysis</h3><p>Choose an original recipe or aggregate report. The table must match exactly, including row order and file encoding.</p>'+
    '<label class="field">Recipe or report<input id="tr-verify" type="file" accept=".json,application/json"></label>'+
    (previous.length?'<label class="field">Saved local runs<select id="tr-previous"><option value="">Select a saved run</option>'+
       previous.map((r,i)=>'<option value="'+i+'">'+esc(r.at)+' · '+esc(METHODS[r.input?.plan?.method]||'Analysis')+'</option>').join('')+'</select></label>':'')+'</section>'+
    '<section class="card" id="tr-result" hidden><h2>Aggregate result</h2><div id="tr-metrics"></div>'+
    '<p>Saving stores this recipe and the aggregate result in the device’s project history. Check your data-use terms before exporting small counts or sharing a receipt.</p>'+
    '<div class="actions"><button class="btn primary" id="tr-save">Save to run history</button><button class="btn" id="tr-export">Export report</button></div></section></div>';
  const root=$('#tr-root',main), el=id=>$('#tr-'+id,root);
  let worker,seq=0,recipe=null,report=null;
  const active=()=>root.isConnected && store.project.id===pid;
  function invalidate(){
    ++seq;recipe=report=null;
    el('run').disabled=el('recipe').disabled=true;
    el('plan').replaceChildren();
    el('result').hidden=true;
    el('metrics').replaceChildren();
    el('guide').textContent=explanations[el('method').value];
    if(el('previous'))el('previous').value='';
  }
  function clear(){
    worker?.terminate();worker=null;invalidate();
    el('design').hidden=true;
    for(const name of ['id','x','y'])el(name).replaceChildren();
    el('size').textContent='';
    el('file').value=el('verify').value='';
    el('status').textContent='Cleared. The file is no longer held in the worker.';
  }
  const detached=new MutationObserver(()=>{
    if(!root.isConnected){worker?.terminate();detached.disconnect();}
  });
  detached.observe(document.body,{childList:true,subtree:true});
  function showPlan(data) {
    recipe=data;
    el('run').disabled=el('recipe').disabled=false;
    for(const key of ['id','x','y','method','missing'])el(key).value=String(recipe.plan[key]);
    el('guide').textContent=explanations[recipe.plan.method];
    el('plan').innerHTML='<p>Source SHA-256 <code class="review-digest">'+data.fileSha256+'</code></p>'+
      '<p>Recipe SHA-256 <code class="review-digest">'+data.sha256+'</code></p>';
  }
  function showReport(result) {
    report=result;
    showPlan(report.recipe);
    el('metrics').innerHTML=resultView(report);
    el('result').hidden=false;
    el('save').disabled=false;
  }
  function ask(action,payload={}) {
    if(!worker)return;
    const id=++seq;
    el('status').textContent=action==='load'?'Reading the local file…':'Verifying source and settings…';
    worker.onmessage=({data})=>{
      if(!active()||data.id!==seq||data.id!==id)return;
      if(data.error){invalidate();el('status').textContent=data.error;return;}
      const r=data.result;
      if(action==='load'){
        const {headers,records}=r;
        el('size').textContent=records+' records · '+headers.length+' columns';
        for(const [i,k] of ['id','x','y'].entries()){
          el(k).replaceChildren(...headers.map((name,j)=>new Option((j+1)+' · '+name,String(j))));
          el(k).selectedIndex=i;
        }
        el('design').hidden=false;
        el('status').textContent='Table loaded locally. Confirm the column roles and missing-data policy.';
      } else if(action==='freeze'){
        showPlan(r);el('status').textContent='Settings frozen. Export the recipe before calculating if you need an independent record.';
      } else if(action==='run'){
        showReport(r);el('status').textContent='Complete. Results have not been saved.';
      } else {
        showReport(r.actual);
        el('status').textContent=r.report?'Verified. The source, settings and recomputed aggregate match.':'Source and recipe verified. Calculated a new result.';
      }
    };
    worker.postMessage({id,action,...payload},payload.bytes?[payload.bytes.buffer]:[]);
  }
  el('clear').onclick=clear;
  el('file').onchange=async event=>{
    const file=event.target.files[0];
    clear();
    if(!file)return;
    const at=seq;
    if(file.size>TABLE_LIMIT){el('status').textContent='Choose a UTF-8 file up to 4 MiB.';return;}
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(!active()||at!==seq)return;
      worker=new Worker(new URL('../../../../lib/table-replay-worker.mjs',import.meta.url),{type:'module'});
      worker.onerror=()=>{clear();el('status').textContent='The local worker stopped. Reopen this analysis and select the file again.';};
      ask('load',{bytes});
    }catch{if(active()&&at===seq)el('status').textContent='Could not read this local file.';}
  };
  for(const name of ['method','id','x','y','missing'])el(name).onchange=()=>{
    invalidate();el('status').textContent='Settings changed. Freeze the new analysis before calculating.';
  };
  el('freeze').onclick=()=>{
    invalidate();
    ask('freeze',{spec:{method:el('method').value,id:el('id').selectedIndex,x:el('x').selectedIndex,y:el('y').selectedIndex,missing:el('missing').value}});
  };
  el('run').onclick=()=>{if(recipe)ask('run',{recipe});};
  el('verify').onchange=async event=>{
    const file=event.target.files[0]; event.target.value='';
    if(!file)return;
    invalidate();const at=seq;
    try{
      if(file.size>8192)throw Error();
      const raw=await file.text();
      if(active()&&at===seq)ask('verify',{raw});
    }catch{if(active()&&at===seq)el('status').textContent='Choose the original JSON file up to 8 KiB.';}
  };
  if(el('previous'))el('previous').onchange=event=>{
    const choice=event.target.value;
    invalidate();
    if(choice!==''){
      el('previous').value=choice;
      const run=previous[Number(choice)];
      ask('verify',{raw:JSON.stringify({schema:'cerebro-table-report-v1',recipe:run.input,result:run.result,sha256:run.fullResultSha256})});
    } else el('status').textContent='Choose a saved run or freeze a new analysis.';
  };
  el('recipe').onclick=()=>{if(recipe)download('Cerebro-Table-Recipe.json',JSON.stringify(recipe),'application/json');};
  el('export').onclick=()=>{if(report)download('Cerebro-Table-Report.json',JSON.stringify(report),'application/json');};
  el('save').onclick=async()=>{
    if(!report)return;
    const result=report;
    el('save').disabled=true;
    try {
      const record=await logRun('table-replay',result.recipe,result.result,{methodVersion:RECIPE_VERSION,projectId:pid,
        resultData:{schema:result.schema,recipe:result.recipe,result:result.result}});
      if(active()&&result===report)el('status').textContent=record.persistence==='local'?'Saved locally. Select the identical file to reproduce this result.':'The result is not saved durably. Export a copy now.';
    }catch{
      if(active()&&result===report){el('status').textContent='Unable to save the analysis.';el('save').disabled=false;}
    }
  };
}
