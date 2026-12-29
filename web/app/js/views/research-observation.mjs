import { $, pageHead, metric, table, download, notice } from '../ui.mjs';
import { PHASES, STOPS, MAX_BYTES, newPlan, loadPlan, serialize, status, inspectFile, finish, summarize } from '../../../lib/research-observation.mjs';

const steps = {
  found:['Locate the sleep study','The researcher opened Review sleep results without a direct link.','Study found'],
  inspected:['Read the errors','Ask for the most frequent error when the reference stage is REM. Confirm that they inspected the selected row.','Errors inspected'],
  exported:['Check the original export','Choose the researcher’s original JSON export. All settings and counts must match the assigned task.','Choose first export'],
  reopened:['Check a second profile','Observe the researcher reopening the file in a separate profile. Check the copy they exported from that profile.','Choose second export'],
  assessed:['Confirm the decision','Observe the assessment saved in the second profile. Record an interruption if it was never saved.','Assessment saved']
};
const descriptions = {access:'Access problem',navigation:'Could not find a step',comparison:'Comparison unresolved',
  interruption:'Session interrupted',withdrawal:'Stopped by researcher'};
const feedback = {'wrong-selection':'The study settings differ from the assigned task.',
  'unreadable':'This file could not be read within the 32 KiB limit.',
  rejected:'The export does not match the installed evidence or its original file format.'};
const duration=ms=>ms===null?'Unmeasured':(ms/1000).toFixed(1)+' s';
const rate=value=>value===null?'Withheld':(value*100).toFixed(1)+'%';
const select=(id,label,items)=>'<label class="field">'+label+'<select id="ro-'+id+'">'+
  items.map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('')+'</select></label>';
const numbers=(size,start=1)=>Array.from({length:size},(_,i)=>[i+start,i+start]);
const file=(id,label,multiple=false)=>'<label class="field">'+label+'<input id="ro-'+id+
  '" type="file" accept=".json,application/json" style="max-width:100%"'+(multiple?' multiple':'')+'></label>';
const button=(id,label,primary=false)=>'<button class="btn'+(primary?' primary':'')+'" id="ro-'+id+'">'+label+'</button>';
const suffix=plan=>plan.mode+'-'+plan.sha256.slice(0,10);
const mode=plan=>plan.mode==='pilot'?'Research pilot':'Practice round';
const text=async file=>{
  if(!file || !file.size || file.size>MAX_BYTES)throw Error('Invalid file size.');
  return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
};

function results(summary) {
  const s=summary;
  return '<h3>'+mode(s)+' · '+s.recorded+' of '+s.planned+' sessions recorded</h3>'+
    (s.missing?notice(s.missing+' missing. Both completion rates are withheld until all slots are accounted for.','warn'):'')+
    '<div class="metrics">'+
    metric('Completed',rate(s.completionFraction),s.complete+' assessed · '+s.stopped+' stopped')+
    metric('Without help or file errors',rate(s.cleanFraction),s.withoutHelpOrErrors+' completed unaided')+
    metric('Reopened',s.reopened,s.sessionsWithErrors+' sessions with rejected files')+
    metric('Unresolved file errors',s.unresolved+' sessions',s.fileFailures+' failed checks · '+s.helpRequests+' help events')+'</div>'+
    table(['Observed interval','Median','Sessions measured'],[
      ['Start to second export',s.timeToReopen],['Start to saved assessment',s.timeToFinish],
      ['Last file error to second export',s.lastErrorToReopen]
    ].map(([label,stats])=>[label,duration(stats.medianMillis),stats.measured]))+
    '<p class="small muted">Each interval includes only sessions reaching both steps. Missing or stopped sessions may take longer. '+
    'The observer reports who operated each profile. The files cannot prove separate profiles or reviewer independence.</p>';
}

export function render(main) {
  main.innerHTML=pageHead('Overview / Replay and recovery','Observe a sleep review',
    'Time the trip from finding a study to verifying the result in another browser profile.',
    '<a class="btn" href="#overview/operations">Replay and recovery</a>')+
    '<div id="ro" class="stack">'+
    '<section class="card" id="ro-setup"><h2>Prepare an observation round</h2>'+
    '<p>Keep this tab with the observer. Use the same exported plan for the whole round. Assign one numbered slot per researcher before starting. Keep names separately.</p>'+
    '<div class="grid2"><div class="stack">'+select('mode','Purpose',[['rehearsal','Practice with the observer'],['pilot','Research pilot']])+
    select('size','Planned sessions',numbers(6,5))+button('create','Create plan',true)+'</div><div class="stack">'+
    file('open','Or reopen your original plan')+
    '<p class="small muted">Use the original JSON files. The observer tool keeps its own records in memory. Navigating away clears unsaved work. '+
    'Follow the study’s consent, access and retention requirements.</p></div></div></section>'+
    '<section class="card" id="ro-plan" hidden></section><section class="card" id="ro-observe" hidden></section>'+
    '<p id="ro-status" role="status"></p><section class="card" id="ro-report" hidden></section></div>';
  const root=$('#ro',main);
  const el=id=>$('#ro-'+id,root);
  let plan,events,slot,start,generation=0,active=false,busy=false,receipt,summary,roundGen=0;
  const used=new Set();
  const tell=s=>{el('status').textContent=s;};
  const valid=id=>root.isConnected && generation===id;
  const lock=value=>{
    busy=value;
    for(const x of el('observe').querySelectorAll('button,input,select'))x.disabled=value;
  };
  const setup=async operation=>{
    const id=++generation;
    tell('Checking the plan…');
    try {
      const next=await operation();
      if(!valid(id))return;
      plan=next;
      el('setup').hidden=true;
      el('plan').hidden=false;
      el('plan').innerHTML='<div class="eyebrow">'+mode(plan)+' · '+plan.size+' slots · '+plan.sha256.slice(0,10)+'</div>'+
        '<h2>Sleep Telemetry · REM errors</h2><p>Use full recordings and both EEG and EOG. Ask the researcher to inspect REM disagreements, '+
        'export the review, reopen it in another profile, export a second copy and save an assessment there.</p>'+
        '<p class="small muted">All 25 counts and the exact installed task are checked in both exports. The observer confirms actions and any help. Use one awake device for timing. Keep this tab open.</p>'+
        '<div class="actions">'+button('plan-save','Export round plan',true)+button('reset','Clear round')+'</div>';
      el('plan-save').onclick=()=>download('sleep-plan-'+suffix(plan)+'.json',serialize(plan));
      el('reset').onclick=()=>{if(!active && !receipt)render(main);};
      el('observe').hidden=false;
      el('report').hidden=false;
      report();
      ready();
      tell('Save the round plan before leaving this tab.');
    } catch { if(valid(id))tell('Plan unavailable. Choose the original plan for this installed release.'); }
  };
  function ready() {
    active=false;
    receipt=null;
    events=[];
    busy=false;
    el('reset').disabled=false;
    const options=numbers(plan.size).filter(([number])=>!used.has(number));
    el('observe').innerHTML='<h2>Observe one session</h2>'+
      (options.length?'<div class="grid2">'+select('slot','Assigned slot',options)+
        '<p>Begin when the researcher receives the task on the project overview. Record every attempt, including a stop.</p></div>'+
        '<div class="actions">'+button('start','Start observation',true)+'</div>':
        '<p>All slots have been used in this tab. Combine the exported records below.</p>');
    if(options.length)el('start').onclick=()=>{
      if(active)return;
      slot=Number(el('slot').value);
      if(used.has(slot))return;
      active=true;
      el('reset').disabled=true;
      start=performance.now();
      tell('Timing started. No automatic activity tracking is enabled.');
      draw();
    };
  }
  async function add(action) {
    if(!active || busy)return;
    const ms=Math.round(performance.now()-start);
    if(ms>86400000 || ms<0) { tell('Timing stopped outside the 24-hour observation limit. Count this session as missing.');return; }
    if(ms===0 && STOPS.includes(action)){tell('The clock has not advanced. Record the stop again.');return;}
    events.push({action,ms});
    const state=status(events);
    if(state.next!==null) {
      draw();
      tell(feedback[action] ? feedback[action]+' The failure is retained. Retry this step or record a stop.' :
        action==='help'?'Help recorded. Timing continues.':'Step recorded.');
      return;
    }
    const id=++generation;
    lock(true);
    try{
      const output=await finish(plan,slot,events);
      if(!valid(id))return;
      used.add(slot);
      receipt=output;
      active=false;
      el('observe').innerHTML='<h2>Slot '+slot+' · '+(state.complete?'Assessment recorded':descriptions[state.stop])+'</h2>'+
        '<p>'+duration(ms)+' elapsed · '+state.failures+' file errors · '+state.assistance+' help events.</p>'+
        '<div class="actions">'+button('save','Export session',true)+button('next','Continue to next slot')+'</div>';
      el('next').disabled=true;
      el('save').onclick=()=>{
        download('sleep-session-'+suffix(plan)+'-'+slot+'.json',serialize(receipt));
        el('next').disabled=false;
      };
      el('next').onclick=()=>{ready();tell('Keep the saved files private.');};
      tell('Export this record before continuing. The session file contains elapsed times.');
    }catch { if(valid(id))tell('Session could not be sealed. Leave this slot missing in the report.'); }
  }
  function draw() {
    const state=status(events),action=state.next,[label,instruction,control]=steps[action];
    const pick=['exported','reopened'].includes(action),limit=events.length>=249;
    el('observe').innerHTML='<div class="eyebrow">Slot '+slot+' · Step '+(PHASES.indexOf(action)+1)+' of 5</div>'+
      '<h2>'+label+'</h2><p id="ro-instruction">'+instruction+'</p>'+
      '<p class="small">'+duration(state.elapsed)+' at last action · '+state.failures+' file errors · '+state.assistance+' help events</p>'+
      (limit?notice('Event limit reached. Record a stop to retain the session.','warn'):
      (action==='reopened'?'<label><input type="checkbox" id="ro-second"> I observed the file reopen in another profile.</label>':'')+
      (pick?file('check',control):button('step',control,true))+
      '<div class="actions">'+button('help','Record help')+'</div>')+
      '<hr class="divider"><div class="grid2">'+select('reason','Reason for stopping',STOPS.map(k=>[k,descriptions[k]]))+
      '<div class="actions">'+button('stop','Stop and record')+'</div></div>';
    const nextHeading=$('h2',el('observe'));
    nextHeading.tabIndex=-1;
    nextHeading.focus({preventScroll:true});
    el('stop').onclick=()=>add(el('reason').value);
    if(limit)return;
    el('help').onclick=()=>add('help');
    if(!pick)el('step').onclick=()=>add(action);
    else {
      if(action==='reopened'){
        el('check').disabled=true;
        el('second').onchange=()=>{el('check').disabled=!el('second').checked;};
      }
      el('check').onchange=async event=>{
        const src=event.target.files[0];
        event.target.value='';
        if(!src || busy || !active || (action==='reopened' && !el('second').checked))return;
        const id=++generation;
        lock(true);
        let result='unreadable';
        try{if(src.size>0 && src.size<=MAX_BYTES)result=await inspectFile(plan,new Uint8Array(await src.arrayBuffer()));}catch{}
        if(!valid(id))return;
        lock(false);
        await add(result==='matched'?action:result);
      };
    }
  }
  function report() {
    el('report').innerHTML='<h2>Combine the round</h2>'+
      '<p>Choose every exported session, including stops. A second record for a slot blocks the report. Check the list against your assignment log before sharing.</p>'+
      file('sessions','Session records',true)+'<div class="actions">'+button('calculate','Check records')+
      button('summary-save','Export summary')+button('forget','Clear records')+'</div>'+
      '<p id="ro-report-status" role="status"></p><div id="ro-results"></div>'+
      '<p class="small muted">The summary omits slots and individual timelines. Small group statistics can still identify a researcher. Review before sharing.</p>';
    const reset=()=>{
      roundGen++;summary=null;
      el('summary-save').disabled=true;
      el('calculate').disabled=!el('sessions').files.length;
      el('results').replaceChildren();el('report-status').textContent='';
    };
    reset();
    el('sessions').onchange=reset;
    el('forget').onclick=()=>{el('sessions').value='';reset();};
    el('calculate').onclick=async()=>{
      reset();
      const id=roundGen;
      el('calculate').disabled=true;
      try {
        const files=[...el('sessions').files];
        if(files.length>plan.size)throw Error();
        const candidate=await summarize(plan,await Promise.all(files.map(text)));
        if(!root.isConnected || id!==roundGen)return;
        summary=candidate;
        el('results').innerHTML=results(candidate);
        el('summary-save').disabled=false;
        el('report-status').textContent='Check the recorded sessions against the assignment log.';
      }catch{
        if(root.isConnected && id===roundGen)el('report-status').textContent='Check for duplicate slots, changed files or sessions from another round.';
      } finally { if(root.isConnected && id===roundGen)el('calculate').disabled=false; }
    };
    el('summary-save').onclick=()=>{if(summary)download('sleep-observation-summary.json',serialize(summary));};
  }
  el('create').onclick=()=>setup(()=>newPlan(Number(el('size').value),el('mode').value));
  el('open').onchange=event=>{
    const chosen=event.target.files[0];event.target.value='';
    if(chosen)setup(async()=>loadPlan(await text(chosen)));
  };
}
