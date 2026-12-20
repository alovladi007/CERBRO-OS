// Keep person-balanced estimates separate from pooled, trial-weighted scenarios.
export const plans = {screen:'Screening only', add20:'Add first 20', add40:'Add first 40',
  add80:'Add first 80', all:'Add all feedback', feedback:'Feedback alone'};
export const days = {both:'Both sessions',four:'Session 4',five:'Session 5'};
export const bands = {full:'All bands',low:'8–12 Hz',middle:'12–18 Hz',high:'18–30 Hz'};
const sum = row => row.reduce((a,b)=>a+b,0);
const count = x => Number.isSafeInteger(x) && x>=0;
const close = (x,y,t=1e-12) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x-y)<=t;
const pair = a => Array.isArray(a) && a.length===2 && a.every(x=>Number.isFinite(x) && Math.abs(x)<=1) && a[0]<=a[1];
function check(ok) { if(!ok) throw new Error('Inconsistent calibration summary'); }

export function checkCalibration(r) {
  check(r.schema==='cerbro-graz-b-v1' && r.protocol==='c8413b66a72a07ecb5fefeb396aa6a8eef1b34d8' &&
    r.manifestSha256==='fb407aa8c26ab12f0d8609c3dba8fb646b294146d775ed1b42368559d09d6b90' &&
    r.files===18 && r.sessions===45 && r.participants===9 && r.bytes===477981271 && r.fits===432 && r.draws===20000);
  const s=r.screening, t=r.totals, p=r.results.post.full.both.all;
  check(s.length===5 && t.samples===70942680 && t.trials===6520 && t.retained===5267 && t.flagged===1253);
  for(const key of ['samples','trials','retained','flagged','nonfinite','incomplete'])
    check(s.every(row=>count(row[key])) && sum(s.map(row=>row[key]))===t[key]);
  check(s.every(x=>x.trials===x.retained+x.flagged+x.incomplete+x.nonfinite));
  const train=r.training, base=s[0].retained+s[1].retained;
  check(train.screen===base && train.feedback===s[2].retained && train.all===base+train.feedback);
  for(const k of [20,40,80]) check(train['add'+k]===base+9*k);
  check(p.improved===7 && p.declined===2 && sum(p.cells[0])===1118 && sum(p.cells[1])===1123);
  const n={four:s[3].retained,five:s[4].retained,both:t.retained-train.all};
  for(const window of ['post','pre']) for(const band of Object.keys(bands)) {
    const byDay=r.results[window][band];
    for(const day of Object.keys(days)) {
      const ref=byDay[day].screen;
      for(const key of Object.keys(plans)) {
        const a=byDay[day][key];
        check(pair(a.ci) && a.ci[0]>=0 && pair(a.paired95) && pair(a.omitOne));
        check(Number.isFinite(a.score) && a.score>=0 && a.score<=1 && close(a.change,a.score-ref.score));
        check(count(a.improved) && count(a.declined) && a.improved+a.declined<=9);
        check(a.cells.length===2 && sum(a.cells.flat())===n[day]);
        a.cells.forEach((cells,i)=>{
          check(cells.length===4 && cells.every(count));
          const [both,gain,loss,wrong]=cells;
          const baseline=ref.cells[i];
          check(baseline[1]===0 && baseline[2]===0 && both+loss===baseline[0] && gain+wrong===baseline[3]);
          check(sum(cells)>0 && sum(cells)===sum(r.results.post.full[day].screen.cells[i]));
          if(day==='both') check(cells.every((v,j)=>v===byDay.four[key].cells[i][j]+byDay.five[key].cells[i][j]));
        });
      }
    }
  }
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

export function matchesReport(reference,report) {
  checkCalibration(reference);
  return equal(reference,report);
}

export function calibrationCSV(r) {
  checkCalibration(r);
  const rows=['window,band,evaluation,training,training_trials,balanced_accuracy,ci_low,ci_high,change,paired_low,paired_high,improved,declined,left_both,left_gain,left_loss,left_wrong,right_both,right_gain,right_loss,right_wrong'];
  for(const w of ['post','pre']) for(const b of Object.keys(bands)) for(const d of Object.keys(days))
    for(const k of Object.keys(plans)) {
      const a=r.results[w][b][d][k];
      rows.push([w,b,d,k,r.training[k],a.score,...a.ci,a.change,...a.paired95,a.improved,a.declined,...a.cells.flat()].join(','));
    }
  return rows.join('\r\n')+'\r\n';
}

export function checkMatched(a, study) {
  check(a.schema==='cerbro-graz-b-matched-v1' && a.sourceProtocol===study.protocol &&
    a.participants===study.participants && a.testTrials===study.totals.retained-study.training.all &&
    a.draws===250 && a.resamples===20000 && a.fits===6*a.draws*a.participants &&
    a.decisions===a.testTrials*a.draws*6 && equal(a.training,[40,80,80]));
  for(const window of ['post','pre']) {
    const {scores,session,size}=a.results[window];
    check(Object.values(scores).every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    check(close(session.change,scores.extraFeedback-scores.extraScreen) && close(size.change,scores.extraScreen-scores.base));
    for(const contrast of [session,size]) {
      check(pair(contrast.participant95) && pair(contrast.sampling95) &&
        count(contrast.improved) && count(contrast.declined) && contrast.improved+contrast.declined<=a.participants &&
        count(contrast.positiveDraws) && contrast.positiveDraws<=a.draws);
    }
  }
  return true;
}
