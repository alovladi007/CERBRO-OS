import { $, table, notice } from '../ui.mjs';
import { inspectExposure, LIMIT } from '../../../lib/exposure-screen.mjs';

export const exposurePanel='<section class="card" id="exposure-panel">'+
  '<div class="eyebrow">Separate checkpoint review · Local only</div>'+
  '<h2>Did evaluation recordings appear in training?</h2>'+
  '<p>Inspect a categorical report from the offline exposure checker. Keep participant lists, checkpoint files and the private review record outside this page.</p>'+
  '<label class="field">Operator report · JSON, up to 2 KiB<input id="exp-file" style="max-width:100%" type="file" accept=".json,application/json"></label>'+
  '<button id="exp-clear" class="btn" disabled>Clear report</button>'+
  '<div id="exp-result" role="status"></div>'+
  '<details><summary>Which study does this cover?</summary><p>Ask the operator to match the reviewed checkpoint and protocol to your task. '+
  'The export has no model name, participant IDs, paths or timestamps. This screen cannot attach a report to any catalogue entry or verify its issuer.</p>'+
  '<p>Only the original output of <code>scripts/exposure_stream.py</code> is supported. The file stays in memory. Check comparability of the participant codes and the completeness of upstream data with the custodian.</p></details></section>';

const readings={unknown:'Unknown',present:'Match found',noneListed:'No match listed',
  complete:'Declared complete',partial:'Partial',missing:'Missing',
  overlap:'Overlap',unresolved:'Unresolved',noListedOverlap:'No overlap listed'};
const next={
  overlap:'Investigate shared recordings or people before using this split. Keep known exposure visible in the results.',
  unresolved:'Coverage or participant linkage remains unresolved. Reserve a prospective cohort before making an independence claim.',
  noListedOverlap:'No shared items were listed. Verify file conversions, aliases, source coverage and access terms separately.'
};

export function exposureResult({probe,pretraining,reason}) {
  return '<h3>'+readings[reason]+'</h3>'+table(['Comparison with evaluation','Inventory','People','Recordings','Finding'],
    [['Local training',probe],['Pretraining',pretraining]].map(([label,r])=>[label,readings[r.coverage],
      readings[r.people],readings[r.recordings],readings[r.status]]))+
    notice(next[reason],reason==='noListedOverlap'?'':'warn')+
    '<p class="small muted">The operator reported matching file fingerprints. No result proves permission, identity resolution or independence.</p>';
}

export function wireExposure(main) {
  const root=$('#exposure-panel',main), file=$('#exp-file',root),clear=$('#exp-clear',root),result=$('#exp-result',root);
  let generation=0;
  const reset=()=>{generation++;file.value='';clear.disabled=true;result.replaceChildren();};
  clear.onclick=reset;
  file.onchange=async()=>{
    const f=file.files[0];
    reset();
    if(!f)return;
    const version=generation;
    clear.disabled=false;
    result.textContent='Checking report…';
    try{
      if(!f.size || f.size>LIMIT)throw Error();
      const data=inspectExposure(new Uint8Array(await f.arrayBuffer()));
      if(!root.isConnected || generation!==version)return;
      result.innerHTML=exposureResult(data);
      const region=$('.table-wrap',result);
      if(region){region.tabIndex=0;region.setAttribute('role','region');region.setAttribute('aria-label','Exposure review');}
    }catch{
      if(root.isConnected && generation===version)result.textContent='Report unavailable. Choose the original operator export with no private fields.';
    }
  };
}
