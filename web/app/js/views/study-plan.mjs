import {store} from '../store.mjs';
import {$,esc,metric,notice,pageHead} from '../ui.mjs';
import {MRI_SOURCE, MRI_TOOL,readMriReceipt} from '../../../lib/mri-quality.mjs';
import {fieldsFor} from './protocols.mjs';
import {applyStudyEdit,inspectStudyPlans,overviewGroups,prepareStudyEdit} from '../../../lib/study-plan.mjs';

const labels={analysis:'Pending analysis',review:'Pending review','follow-up':'Follow-up needed',
  blocked:'Records changed',invalid:'History problem',checked:'Checked locally',withdrawn:'Withdrawn'};
const actions={link:'Saved run linked by user',check:'Checked locally','follow-up':'Follow-up requested',withdraw:'Withdrawn'};
const open=status=>!['checked','withdrawn'].includes(status);
const date=iso=>esc(new Date(iso).toLocaleString());
const short=text=>esc(text.length>95 ? text.slice(0,92)+'…' : text);
const code=value=>'<code style="overflow-wrap:anywhere">'+esc(value)+'</code>';
const field=(label,value)=>'<p class="small">'+label+' '+code(value)+'</p>';
const option=(index,text)=>'<option value="'+index+'">'+text+'</option>';
const selected=(control,options)=>control.value==='' ? null : options[Number(control.value)];
const sourceVersion=source=>source.inventorySchema===MRI_SOURCE ? 'Private source record' : source.version ? 'Release '+esc(source.version) : 'Inventory snapshot · release unspecified';
const sourceName=source=>esc(source.title)+(source.metadata ? ' · metadata only' : '');
const question=protocol=>protocol.sections.find(s=>s.id==='question').value;

function sourceInfo(s) {
  if(s.inventorySchema===MRI_SOURCE) return '<p><strong>Private MRI acquisition</strong></p>'+
    field('Source commitment',s.commitment)+'<p class="small">Only a matching MRI quality run can be linked. '+
    'Keep the private anchor outside this app. File identity and permission require independent review.</p>';
  return '<p><strong>'+sourceName(s)+'</strong><br>'+sourceVersion(s)+'</p>'+
    '<p class="small">'+esc(s.credit)+' · '+esc(s.license)+'</p>'+
    field(s.doi ? 'DOI' : 'Source URL',s.doi || s.url)+
    '<p class="small">'+Object.entries(s.counts).map(([k,v])=>v.toLocaleString('en-US')+' '+esc(k)).join(' · ')+'</p>'+
    (s.id==='chb'?'<p class="small">This version covers the original benchmark. The monitoring extension is separate.</p>':'')+
    (s.note ? '<p class="small muted">'+esc(s.note)+'</p>' : '');
}

function protocolInfo(protocol,id) {
  return '<h3>'+esc(protocol.title)+' · version '+protocol.version+'</h3>'+
    '<p>Template '+esc(protocol.template)+'</p>'+field('Protocol ID',id)+
    protocol.sections.map(section=>'<p><strong>'+esc(section.label)+'</strong><br><span style="white-space:pre-wrap">'+
      (section.value.trim() ? esc(section.value) : 'Not specified')+'</span></p>').join('');
}

function createCard(board) {
  const {sources,protocols}=board;
  return '<section class="card"><details id="sp-create"'+(board.plans.length ? '' : ' open')+'>'+
    '<summary>Plan an analysis</summary>'+
    '<p>Choose a published study and a numbered project protocol. Freezing saves the source record and protocol text as they appear now. '+
    'The source fingerprint covers the catalogue description. It cannot verify a recording or grant permission to use data.</p>'+
    (!sources.length ? notice('Public inventory checks are unavailable. Public sources are paused.','warn') : '')+
    (!protocols.length ? '<p>Save a numbered protocol with a title and a research question to begin. '+
      '<a href="#protocols/new">Create a protocol</a></p>' : '')+
    '<form id="sp-form" autocomplete="off"><div class="grid2">'+
    '<div><label class="field">Study source<select id="sp-source" required><option value="">Choose a study</option>'+
    sources.map((s,i)=>option(i,sourceName(s))).join('')+option('mri','Private MRI · import source receipt')+
    '</select></label><div id="sp-local-source" hidden><label class="field">Source receipt · up to 160 bytes'+
    '<input id="sp-mri" type="file" accept=".json,application/json"></label>'+
    '<p class="small">Use the source receipt from <a href="#research-labs/mri-review">MRI quality review</a>. '+
    'Do not select a private anchor or scan.</p></div><div id="sp-source-summary"></div></div>'+
    '<div><label class="field">Saved protocol<select id="sp-protocol" required><option value="">Choose a protocol</option>'+
    protocols.map((p,i)=>option(i,short(p.snapshot.title)+' · v'+p.snapshot.version)).join('')+
    '</select></label><div id="sp-protocol-summary"></div></div></div>'+
    '<label class="field">Planned analysis (optional)<textarea id="sp-analysis" rows="2" maxlength="500" '+
    'placeholder="Which question or comparison should this run address?"></textarea></label>'+
    '<p class="small muted">Keep patient identifiers and sensitive details out of plans and notes. Protocol edits create a mismatch with the frozen copy.</p>'+
    '<div class="actions"><button class="btn primary" id="sp-freeze" type="submit" disabled>Freeze plan</button>'+
    '<a class="btn" href="#research-labs/reproduce">Reproduce public results</a>'+
    '<a class="btn" href="#protocols">Saved protocols</a><a class="btn" href="#research-labs/study-inventory">Browse studies</a></div></form>'+
    '</details></section>';
}

function summary(plans) {
  const count=key=>plans.filter(item=>item.status===key).length;
  return '<div class="metrics" id="sp-stats">'+
    metric('Open items',plans.filter(p=>open(p.status)).length,count('analysis')+' pending analysis')+
    metric('Pending review',count('review'),count('follow-up')+' need follow-up')+
    metric('Needs attention',count('blocked')+count('invalid'),'Changed records or damaged history')+
    metric('Checked locally',count('checked'),count('withdrawn')+' withdrawn')+'</div>';
}

function snapshotDetails(item) {
  const {snapshot:s,history,head,snapshotSha256}=item.entry;
  return '<details id="sp-snapshot"><summary>Frozen source and protocol</summary>'+
    sourceInfo(s.source)+field(s.source.inventorySchema===MRI_SOURCE?'Local source ID':'Inventory ID',s.source.id)+field('Source snapshot SHA-256',s.sourceSha256)+
    protocolInfo(s.protocol,s.protocolId)+field('Protocol SHA-256',s.protocolSha256)+
    '</details><details id="sp-history"><summary>Local history · '+(history.length+1)+' entries</summary>'+
    '<ol><li>Plan frozen · '+date(s.at)+field('Plan SHA-256',snapshotSha256)+'</li>'+
    history.map(({body,sha256})=>'<li>'+actions[body.action]+' · '+date(body.at)+
      (body.note ? '<p style="white-space:pre-wrap">'+esc(body.note)+'</p>' : '')+field('Entry SHA-256',sha256)+'</li>').join('')+
    '</ol>'+field('Current fingerprint',head)+
    '<p class="small muted">Digests detect mismatches. Anyone with write access could reconstruct a history. The queue does not authenticate reviewers.</p></details>';
}

function runInfo(run,linked) {
  return '<p><strong>'+esc(run.tool)+'</strong> · '+date(run.at)+'<br>Method '+esc(run.methodVersion)+'</p>'+
    field('Run ID',run.id)+field('Saved result SHA-256',run.resultSha256)+field('Input SHA-256',run.inputSha256)+
    (run.fullResultSha256 ? field('Recorded full output SHA-256',run.fullResultSha256) : '')+
    (linked ? field('Run record SHA-256',run.recordSha256)+'<p class="small muted">'+(run.inputRetained ? 'Input retained at assignment.' : 'Input omitted at assignment. Only its recorded fingerprint remains.')+
      ' The result check covers the saved summary. Omitted inputs and larger outputs cannot be independently reconstructed here.</p>' : '');
}

function linkAction(runs) {
  return '<h3>Assign a saved analysis</h3>'+
    (runs.length ? '<label class="field">Analysis run<select id="sp-run"><option value="">Choose a saved run</option>'+
      runs.map((r,i)=>option(i,short(r.tool)+' · '+date(r.at)+' · '+esc(r.resultSha256.slice(0,10)))).join('')+
      '</select></label><div id="sp-run-meta"></div>'+
      '<p><label><input type="checkbox" id="sp-attest" disabled> I checked that this run belongs to the frozen source and protocol.</label></p>'+
      '<p class="small muted">The app verifies the saved result fingerprint. Only you can attest to the connection. '+
      'A linked run cannot be replaced. Withdraw an incorrect assignment and create a new plan.</p>'+
      '<div class="actions"><button class="btn primary" id="sp-link" disabled>Verify and link run</button>'+
      '<a class="btn" href="#library/runs">Inspect run history</a></div>' :
      '<p>No eligible saved runs. <a href="#lab">Open the analysis lab</a> and save a result in this project.</p>')+
    '<p class="small muted">Only uniquely identified runs with current provenance and result fingerprints appear here.</p>';
}

function reviewActions(item) {
  return '<h3>Record a local assessment</h3>'+
    '<label class="field">Review note or next step<textarea rows="2" id="sp-note" maxlength="1000"></textarea></label>'+
    '<p class="small muted">A follow-up requires a next step. Marking a run checked is a local note, without independent signoff.</p>'+
    '<div class="actions">'+(item.phase==='checked' ? '' :
      '<button class="btn primary" id="sp-check">Mark checked locally</button>')+
    (item.phase==='follow-up' ? '' : '<button class="btn" id="sp-follow">Request follow-up</button>')+
    '<a class="btn" href="#library/runs">Inspect run history</a></div>';
}

function planDetail(item,runs) {
  if (item.status==='invalid') return notice(esc(item.issues[0])+' Compare a known backup before taking further action.','warn');
  const s=item.entry.snapshot, locked=item.status==='blocked', withdrawn=item.status==='withdrawn';
  return '<div class="eyebrow">'+labels[item.status]+'</div>'+
    '<h3>'+esc(s.protocol.title)+' · v'+s.protocol.version+'</h3>'+
    '<p>'+sourceName(s.source)+' · '+sourceVersion(s.source)+'</p>'+
    (s.analysis ? '<p><strong>Planned analysis</strong><br>'+esc(s.analysis)+'</p>' : '')+
    '<p>'+esc(question(s.protocol))+'</p>'+
    '<p class="small muted">Frozen '+date(s.at)+' · '+item.entry.history.length+' updates</p>'+
    (item.issues.length ? notice(item.issues.map(esc).join(' ')+(locked ?
      ' The frozen copy is unchanged. Restore the original records or withdraw this plan. No automatic relinking.' : ''),'warn') : '')+
    (item.status==='analysis' && s.source.inventorySchema!==MRI_SOURCE ? '<div class="actions"><a class="btn" id="sp-reproduce" href="#research-labs/reproduce/'+
      esc(s.source.id)+'">Find public comparisons</a></div>' : '')+
    (item.link ? '<details id="sp-linked" open><summary>Run linked by user</summary>'+runInfo(item.link,true)+'</details>' : '')+
    (item.entry.history.at(-1)?.body.note ? '<p><strong>Latest note</strong><br>'+
      esc(item.entry.history.at(-1).body.note)+'</p>' : '')+
    snapshotDetails(item)+
    (locked || withdrawn ? '' : '<p><a href="#research-labs/'+encodeURIComponent(s.source.route)+'">'+(s.source.inventorySchema===MRI_SOURCE?'Inspect an MRI quality receipt':'Open the source study')+'</a></p>'+
      (item.phase==='analysis' ? linkAction(runs) : reviewActions(item)))+
    (withdrawn ? '<p>This plan is closed. Its snapshots and history remain available.</p>' :
      '<details id="sp-withdraw-panel"><summary>Withdraw this plan</summary>'+
      '<p>Withdrawal is final. It preserves the complete history and leaves the saved protocol and run untouched.</p>'+
      '<label class="field">Reason for withdrawal<textarea rows="2" id="sp-reason" maxlength="1000"></textarea></label>'+
      '<button class="btn danger" id="sp-withdraw">Withdraw plan permanently</button></details>');
}

function queueCard() {
  return '<section class="card" id="sp-queue"><h2>Review queue</h2><div class="grid2">'+
    '<label class="field">Show<select id="sp-filter"><option value="all">All plans</option><option value="open">Open items</option>'+
    Object.entries(labels).map(([key,text])=>option(key,text)).join('')+'</select></label>'+
    '<label class="field">Study plan<select id="sp-current"></select></label></div>'+
    '<p class="small muted" id="sp-count" role="status"></p><div id="sp-detail"></div></section>';
}

export async function homePlanReview(project) {
  const groups=overviewGroups(await inspectStudyPlans(project,fieldsFor));
  const active=groups.filter(g=>open(g.status)).reduce((n,g)=>n+g.count,0);
  const rows=groups.map(({status,count,first})=>{
    const reason=status==='invalid' ? 'Compare the saved history with a trusted backup.' :
      status==='blocked' ? 'Check the source, protocol and linked run.' : '';
    let line='';
    if (first) {
      const release=first.privateSource ? '' : first.release ? ' · Release '+esc(first.release) : ' · Release unspecified';
      line='<p>'+short(first.title)+' · Protocol v'+esc(first.version)+'<br>'+short(first.source)+
        release+(first.metadata ? ' · Metadata only' : '')+(count>1?' · and '+(count-1)+' more':'')+'</p>';
    }
    return '<a class="list-row" data-plan-stage="'+status+'" href="#overview/plan/'+status+'">'+
      '<div><h3>'+labels[status]+' · '+count+'</h3>'+line+(reason?'<p>'+reason+'</p>':'')+'</div>'+
      '<span aria-hidden="true">→</span></a>';
  });
  return '<h3>Study queue · '+active+' open</h3>'+rows.join('')+
    '<p class="small muted">Each link opens a filtered list in this project. Checks are local. Plan status is separate from the sleep review below.</p>';
}

export async function render(main,{params=[]}={}) {
  let stage=params.length===2 && params[0]==='plan' && Object.hasOwn(labels,params[1]) ? params[1] : null;
  function clearDeepLink() {
    if (!stage) return;
    stage=null;
    if (location.hash.startsWith('#overview/plan/')) history.replaceState(history.state,'','#overview/plan');
  }
  const project=store.project;
  main.innerHTML=pageHead('Project / '+esc(project.name),'Study plans',
    'Freeze a source and protocol, link a saved analysis, then track review in this project.',
    '<a class="btn" href="#overview">Project home</a>')+
    '<div id="sp-plan" class="stack" style="min-width:0;overflow-wrap:anywhere">'+
    '<p role="status" id="sp-status" tabindex="-1">Checking this project’s study records…</p>'+
    '<div class="stack" id="sp-body" style="min-width:0"></div>'+
    '<div class="actions"><button class="btn" id="sp-refresh">Refresh checks</button>'+
    '<a class="btn" href="#library">Workspace backup</a></div>'+
    '<p class="small muted">Plans and notes stay in this workspace. Full backups include them. Project sync excludes the queue and saved runs, '+
    'while ordinary protocol drafts can still sync. No independent review, signature or approval is implied.</p></div>';
  const root=$('#sp-plan',main), el=id=>$('#sp-'+id,root);
  const live=()=>root.isConnected && store.project===project;
  let busy=false;
  function tell(message) {
    el('status').textContent=message;
    el('status').focus();
  }
  async function load(focusId=null,message='') {
    const board=await inspectStudyPlans(project,fieldsFor);
    if (!live()) return;
    el('body').innerHTML=summary(board.plans)+createCard(board)+queueCard();
    const transition=async request=>{
      if (busy || !live()) return;
      busy=true;
      const controls=[...root.querySelectorAll('input,button,textarea,select')].filter(c=>!c.disabled);
      for (const control of controls) control.disabled=true;
      el('status').textContent='Verifying frozen records and saving…';
      try {
        const ticket=await prepareStudyEdit(board,request);
        if (!live()) return;
        const saved=await store.update(p=>applyStudyEdit(p,ticket));
        if (!live()) return;
        clearDeepLink();
        await load(ticket.id,saved ? 'Study plan saved locally.' :
          'Change kept in memory only. Export a full workspace backup before leaving.');
      } catch (error) {
        if (live()) tell(error.message || 'Unable to update the study plan.');
      } finally {
        busy=false;
        for (const control of controls) if (control.isConnected) control.disabled=false;
      }
    };

    let localSource=null, selection=0;
    const local=()=>el('source').value==='mri';
    const currentSource=()=>local()?localSource:selected(el('source'),board.sources);
    const preview=()=>{
      el('local-source').hidden=!local();
      const source=currentSource(), protocol=selected(el('protocol'),board.protocols);
      el('source-summary').innerHTML=source ? sourceInfo(source) : '';
      el('protocol-summary').innerHTML=protocol ? '<p>'+esc(question(protocol.snapshot))+'</p>'+
        '<details><summary>Preview full protocol</summary>'+protocolInfo(protocol.snapshot,protocol.id)+'</details>' : '';
      el('freeze').disabled=!source || !protocol;
    };
    el('protocol').onchange=preview;
    el('source').onchange=()=>{selection++;localSource=null;el('mri').value='';preview();};
    el('mri').onchange=async event=>{
      const file=event.currentTarget.files[0], id=++selection;
      localSource=null;preview();event.currentTarget.value='';
      if(!file || !local()) return;
      const field=el('source');
      try {
        const item=await readMriReceipt(file,'source');
        if(!live() || !field.isConnected || id!==selection || !local()) return;
        localSource=item;preview();
        el('status').textContent='Private source receipt checked locally. Select the corresponding protocol.';
      } catch {
        if(live() && field.isConnected && id===selection) tell('Source check failed. Select only the small MRI source receipt.');
      }
    };
    el('form').onsubmit=event=>{
      event.preventDefault();
      const source=currentSource(), protocol=selected(el('protocol'),board.protocols);
      if (source && protocol) void transition({action:'freeze',sourceId:source.id,...(local()?{privateSource:source}:{}),
        protocolId:protocol.id,analysis:el('analysis').value});
    };
    const display=()=>{
      const item=selected(el('current'),board.plans);
      const mri=item?.entry?.snapshot.source.inventorySchema===MRI_SOURCE;
      const available=board.runs.filter(r=>(r.tool===MRI_TOOL)===mri);
      el('detail').innerHTML=item ? planDetail(item,available) :
        '<p>'+(board.plans.length ? 'No plans match this filter.' : 'Freeze a study plan to start the queue.')+'</p>';
      if (!item?.entry) return;
      const planId=item.entry.snapshot.id;
      if (el('run')) {
        el('run').onchange=()=>{
          const row=selected(el('run'),available);
          el('run-meta').innerHTML=row ? runInfo(row,false) : '';
          el('attest').checked=false;
          el('attest').disabled=!row;
          el('link').disabled=true;
        };
        el('attest').onchange=()=>{ el('link').disabled=!el('attest').checked; };
        el('link').onclick=()=>transition({action:'link',planId,runId:selected(el('run'),available)?.id,
          attested:el('attest').checked});
      }
      if (el('follow')) el('follow').onclick=()=>transition({action:'follow-up',planId,note:el('note').value});
      if (el('check')) el('check').onclick=()=>transition({action:'check',planId,note:el('note').value});
      if (el('withdraw')) el('withdraw').onclick=()=>transition({action:'withdraw',planId,note:el('reason').value});
    };
    const filter=()=>{
      const choice=el('filter').value;
      const indices=board.plans.map((p,i)=>i).filter(i=>choice==='all' ||
        (choice==='open' ? open(board.plans[i].status) : board.plans[i].status===choice));
      el('current').innerHTML=indices.map(i=>{
        const item=board.plans[i], s=item.entry?.snapshot;
        return option(i,(i+1)+' · '+labels[item.status]+(s ? ' · '+short(s.protocol.title)+' · '+sourceName(s.source) : ''));
      }).join('');
      el('current').disabled=!indices.length;
      const preferred=indices.find(i=>board.plans[i].entry?.snapshot.id===focusId);
      if (preferred!==undefined) el('current').value=String(preferred);
      el('count').textContent=indices.length+' of '+board.plans.length+' plans shown.';
      display();
    };
    el('current').onchange=display;
    el('filter').onchange=()=>{clearDeepLink();filter();};
    if (stage && !focusId) el('filter').value=stage;
    filter();
    if (stage && !focusId) el('filter').focus();
    if (message) tell(message);
    else el('status').textContent=store.recovery ? 'Workspace in recovery. Export a backup to preserve changes.' : '';
  }
  el('refresh').onclick=()=>{ if (!busy && live()) void render(main,{params:stage?['plan',stage]:[]}); };
  try { await load(); }
  catch (err) { if (live()) tell(err.message || 'Unable to inspect this project.'); }
}
