import { $, esc, table, confirmDialog, download } from '../ui.mjs';

export function replayPanel(teams) {
  return '<section class="card sync-section" id="replay-panel"><h2>Reproduce a public analysis</h2>' +
    '<p>Attach a new check to a team project revision. An operator’s CPU worker reads a verified public dataset. It receives no project text or local files. A second editor or owner can review the result.</p>' +
    '<div class="actions"><label>Team <select id="replay-team">' +
    teams.map((t,i) => '<option value="' + i + '">' + esc(t.name) + '</option>').join('') +
    '</select></label><button class="btn small" id="replay-refresh">Refresh jobs</button></div>' +
    '<p class="muted small" id="replay-message" role="status"></p><div id="replay-body"></div></section>';
}

const display = { queued:'Queued',running:'Running',verified:'Matched',cancelled:'Cancelled',failed:'Failed' };
const failures = { interrupted:'Worker interrupted',timeout:'Time limit',memory:'Memory limit',
  source:'Check cache and dependencies',mismatch:'Result differs from reference',worker:'Worker stopped' };
const button = (i, action, text) => '<button class="btn small" data-replay-index="'+i+'" data-replay-action="'+action+'">'+text+'</button>';

export function wireReplays(screen, teams, projects, client) {
  const panel = $('#replay-panel',screen);
  if (!panel) return;
  const teamChoice = $('#replay-team',panel), body = $('#replay-body',panel), message = $('#replay-message',panel);
  const refresh = $('#replay-refresh',panel);
  let epoch = 0;
  async function load(success = '') {
    const token = ++epoch, team = teams[Number(teamChoice.value)];
    const published = projects.filter(p => p.teamId === team.id);
    body.replaceChildren();
    message.textContent = 'Checking the queue…';
    try {
      const { methods, jobs } = await client.replays(team.id);
      if (token !== epoch || !panel.isConnected) return;
      const launcher = team.role === 'viewer' ? '<p>View only. An editor can queue or review an analysis.</p>' : !published.length ?
        '<p>Publish a project to this team to request a replay.</p>' :
        '<form class="actions" id="replay-form"><label class="field">Server project<select id="replay-project">' +
        published.map((p,i) => '<option value="'+i+'">'+esc(p.name)+' · revision '+p.revision+'</option>').join('') +
        '</select></label><label class="field">Public analysis<select id="replay-method">' +
        methods.map((m,i) => '<option value="'+i+'">'+esc(m.label)+'</option>').join('') +
        '</select></label><button type="submit" class="btn primary">Queue analysis</button></form>';
      const rows = jobs.map((j,i) => {
        const p = published.find(p => p.id === j.projectId);
        const active = ['queued','running'].includes(j.state);
        const review = j.review ? (j.review.verdict === 'accepted' ? 'Accepted' : 'Investigate') +
          (j.review.reviewerDeleted ? ' · former reviewer' : '') :
          j.state !== 'verified' ? '—' : !j.current ? 'Earlier revision' : j.requestedByMe ? 'Needs another reviewer' : 'Awaiting review';
        const controls = [button(i,'export','Receipt')];
        if (j.canWrite && active) controls.push(button(i,'cancel','Cancel'));
        if (j.canWrite && j.state==='verified' && !j.review && j.current && !j.requestedByMe)
          controls.push(button(i,'accepted','Accept'),button(i,'investigate','Investigate'));
        if (!active && team.role==='owner') controls.push(button(i,'remove','Remove'));
        const timing = j.result ? '<br><span class="small muted">' + (j.result.wallMillis/1000).toFixed(2)+' s elapsed · ' +
          (j.result.peakKiB/1024).toFixed(1)+' MiB peak</span>' : '';
        const details = '<details><summary>Run details</summary><p>'+esc(new Date(j.created).toLocaleString())+
          ' · '+j.attempts+' attempts</p><p>Method <code>'+esc(j.method.pin.slice(0,16))+'…</code></p>' +
          '<p>Reference <code>'+esc(j.method.expected.slice(0,16))+'…</code></p></details>';
        return [esc(p?.name || 'Team project')+' · revision '+j.revision+(j.current?'':' (earlier)'),
          esc(j.method.label)+details, display[j.state]+(j.failure?' · '+esc(failures[j.failure] || 'Unknown error'):'')+timing,
          review, '<div class="actions">'+controls.join(' ')+'</div>'];
      });
      body.innerHTML = launcher + (rows.length ? table(['Project','Analysis','Result','Review','Actions'],rows) : '<p>No research jobs for this team yet.</p>') +
        '<p class="small muted">A match means the aggregate result was reproduced exactly. Acceptance records a team decision about that revision. It does not establish scientific or clinical validity.</p>';
      message.textContent = success || jobs.length+' jobs · refresh to see the latest worker status.';
      async function change(action,data) {
        if (token !== epoch || !panel.isConnected) return;
        const controls = [...panel.querySelectorAll('button,select')];
        controls.forEach(b => b.disabled = true);
        message.textContent = 'Updating…';
        try {
          await client.replayAction(team.id,action,data);
          if (token === epoch && panel.isConnected) await load('Team queue updated.');
        } catch (err) {
          if (token === epoch) message.textContent = err.message;
        } finally { controls.forEach(b => b.disabled = false); }
      }
      const form = $('#replay-form',panel);
      if (form) form.onsubmit = event => {
        event.preventDefault();
        const p = published[Number($('#replay-project',panel).value)];
        change('request',{projectId:p.id,revision:p.revision,method:methods[Number($('#replay-method',panel).value)].kind});
      };
      for (const b of body.querySelectorAll('[data-replay-action]')) b.onclick = async () => {
        const j = jobs[Number(b.dataset.replayIndex)], action = b.dataset.replayAction;
        if (action === 'export') {
          const { id,revision,projectHash,method,state,created,updated,attempts,result,failure,review } = j;
          const decision = review && { verdict:review.verdict,at:review.at,reviewerDeleted:review.reviewerDeleted };
          const receipt = { schema:'cerebro-team-replay-v1',id,revision,projectHash,method,state,created,updated,attempts,result,failure,review:decision };
          download('Cerebro-Replay-'+id+'.json',JSON.stringify(receipt,null,2),'application/json');
          return;
        }
        if (action === 'accepted' || action === 'investigate') {
          const label = action === 'accepted' ? 'Accept' : 'Mark for investigation';
          if (await confirmDialog(label+' this matched analysis for revision '+j.revision+'? This decision is final for this run.',{confirmLabel:label}))
            await change('review',{id:j.id,verdict:action});
          return;
        }
        const label = action==='remove'?'Remove this receipt and its review from the team?':'Cancel this analysis for the team?';
        if (await confirmDialog(label,{confirmLabel:action==='remove'?'Remove':'Cancel analysis'})) await change(action,{id:j.id});
      };
    } catch (err) { if (token === epoch) message.textContent = err.message; }
  }
  teamChoice.onchange = refresh.onclick = () => load();
  load();
}
