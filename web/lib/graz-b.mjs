// Keep person-balanced estimates separate from pooled, trial-weighted scenarios.
export const plans = {screen:'Screening only', add20:'Add first 20', add40:'Add first 40',
  add80:'Add first 80', all:'Add all feedback', feedback:'Feedback alone'};
export const comparisons = {full:'Both test sessions · all bands', four:'Session 4 · all bands',
  five:'Session 5 · all bands', low:'Both sessions · 8–12 Hz', middle:'Both sessions · 12–18 Hz',
  high:'Both sessions · 18–30 Hz'};
const sum = row => row.reduce((a,b)=>a+b,0);
const count = x => Number.isSafeInteger(x) && x>=0;
const close = (x,y,t=1e-12) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<=t;
const pair = a => Array.isArray(a) && a.length===2 && a.every(x=>Number.isFinite(x) && Math.abs(x)<=1) && a[0]<=a[1];
function check(ok) { if(!ok) throw new Error('Inconsistent calibration summary'); }

export function checkCalibration(r) {
  check(r.schema==='cerbro-graz-b-summary-v1' && r.protocol==='c8413b66a72a07ecb5fefeb396aa6a8eef1b34d8' &&
    r.manifestSha256==='fb407aa8c26ab12f0d8609c3dba8fb646b294146d775ed1b42368559d09d6b90' &&
    r.files===18 && r.sessions===45 && r.participants===9 && r.bytes===477981271 && r.fits===432 && r.draws===20000);
  const s=r.screening, t=r.totals, p=r.primary;
  check(s.length===5 && t.samples===70942680 && t.trials===6520 && t.retained===5267 && t.flagged===1253);
  for(const key of ['samples','trials','retained','flagged','nonfinite','incomplete'])
    check(s.every(row=>count(row[key])) && sum(s.map(row=>row[key]))===t[key]);
  check(s.every(x=>x.trials===x.retained+x.flagged+x.incomplete+x.nonfinite));
  const train=r.training, base=s[0].retained+s[1].retained;
  check(train.screen===base && train.feedback===s[2].retained && train.all===base+train.feedback);
  for(const k of [20,40,80]) check(train['add'+k]===base+9*k);
  check(JSON.stringify(r.plans)===JSON.stringify(Object.keys(plans)));
  check(p.cells.length===2 && p.cells.every(row=>row.length===4 && row.every(count)));
  check(sum(p.cells[0])===1118 && sum(p.cells[1])===1123 && sum(p.cells.flat())===t.retained-train.all);
  check(p.improved===7 && p.declined===2 && pair(p.paired95) && pair(p.omitOne) && pair(p.ci));
  for(const w of ['pre','post']) for(const key of Object.keys(comparisons)) {
    const a=r.scores[w][key];
    check(a.length===6 && a.every((x,i)=>w==='pre' && key!=='full' && ![0,4].includes(i) ?
      x===null : Number.isFinite(x) && x>=0 && x<=100));
    check(pair(r.intervals[w][key]));
  }
  check(close(100*p.score,r.scores.post.full[4],.005) && close(100*(p.score-p.change),r.scores.post.full[0],.005));
  check(p.paired95.every((x,i)=>close(x,r.intervals.post.full[i],.0000051)));
  return true;
}

export function classMix(cells,left) {
  check(Number.isFinite(left) && left>=0 && left<=1);
  const shifts=cells.map(row=>(row[1]-row[2])/sum(row));
  return {shifts,change:left*shifts[0]+(1-left)*shifts[1]};
}

function equal(a,b) {
  if(a===b) return true;
  if(typeof a==='number') return close(a,b);
  if(!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
  return Object.keys(a).length===Object.keys(b).length && Object.keys(a).every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
}

// Only compare fields actually published. Never render values from a local file.
export function matchesReport(summary,full) {
  try {
    checkCalibration(summary);
    if(full?.schema===summary.schema) return equal(summary,full);
    if(full?.schema!=='cerbro-graz-b-v1') return false;
    for(const k of ['protocol','dataset','files','sessions','bytes','fits','draws','participants','manifestSha256','training','totals','screening'])
      if(!equal(summary[k],full[k])) return false;
    if(!equal(summary.primary,full.results.post.full.both.all)) return false;
    for(const w of ['post','pre']) for(const k of Object.keys(comparisons)) {
      const single=k==='four'||k==='five';
      const row=full.results[w][single?'full':k][single?k:'both'];
      if(!summary.scores[w][k].every((x,i)=>x===null || close(x,100*row[summary.plans[i]].score,.005000001))) return false;
      if(!summary.intervals[w][k].every((x,i)=>close(x,row.all.paired95[i],.0000051))) return false;
    }
    return true;
  } catch { return false; }
}

export function calibrationCSV(r) {
  checkCalibration(r);
  const rows=['comparison,training,training_trials,post_percent,pre_percent'];
  for(const k of Object.keys(comparisons)) r.plans.forEach((plan,i)=>{
    rows.push([k,plan,r.training[plan],r.scores.post[k][i],r.scores.pre[k][i]].join(','));
  });
  return rows.join('\r\n')+'\r\n';
}
