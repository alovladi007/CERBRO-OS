import {pageHead, download, logRun} from '../ui.mjs';
import {store} from '../store.mjs';
import {compareSurvival} from '../../../lib/alteration-survival.mjs';

export function render(main) {
  main.innerHTML = pageHead('Oncology','Survival by alteration','Compare overall survival for two groups from the same cohort, using one baseline alteration classification per patient.') +
    '<form><label>Study and alteration definition<input name="study" required></label><label>Landmark month (optional)<input name="landmark" type="number" min="0" step="any"></label><p>Leave blank for ordinary overall survival. A landmark includes only patients followed beyond that month and measures survival time from the cutoff. Use alteration calls established by the cutoff.</p><label>Clinical CSV or TSV (PATIENT_ID, OS_MONTHS, OS_STATUS)<input name="clinical" type="file" required></label><label>Alteration CSV or TSV (PATIENT_ID, ALTERATION_STATUS)<input name="calls" type="file" required></label><p>Use altered, unaltered, or unknown. Assign unaltered only when the assay covered the alteration. Unmatched patients are excluded. Use de-identified files.</p><button>Compare survival</button></form><pre role="status"></pre><canvas hidden width="720" height="260" style="max-width:100%"></canvas><button data-export disabled>Export cohort results</button>';
  const form=main.querySelector('form'), status=main.querySelector('pre'), canvas=main.querySelector('canvas'), save=main.querySelector('[data-export]');
  let revision=0, report;
  function reset(){revision++;report=null;save.disabled=true;canvas.hidden=true;status.textContent='';}
  form.oninput=reset;
  form.onsubmit=async e=>{
    e.preventDefault();reset();const ticket=revision, projectId=store.project.id;
    try{
      const files=[form.elements.clinical.files[0],form.elements.calls.files[0]];
      if(files.some(f=>!f || f.size>4000000))throw Error('Select two files of up to 4 MB each.');
      const data=await Promise.all(files.map(f=>f.text()));
      if(ticket!==revision)return;
      const cutoff=form.elements.landmark.value;
      const result=compareSurvival(...data,cutoff === '' ? null : Number(cutoff));
      report={study:form.elements.study.value.trim(),endpoint:cutoff === '' ? 'overall survival, months' : 'conditional overall survival, months after landmark',...result};
      const x=result.excluded;
      status.textContent=[result.included+' of '+result.clinicalPatients+' clinical patients included.',
        'Excluded: '+x.unknownAlteration+' unknown or absent alteration calls; '+x.missingOutcome+' missing outcomes. Unmatched call rows: '+x.unmatchedCalls+'.',
        ...(cutoff === '' ? [] : ['Landmark: '+result.landmarkMonths+' months. Follow-up ended at or before cutoff: '+x.atOrBeforeLandmark+'. Times below are months after the landmark.']),
        ...result.strata.map((s,i)=>(i?'Orange':'Blue')+' — '+s.name+': '+s.n+' patients, '+s.events+' deaths, median '+(s.median===null?'not reached':s.median+' months')),
        result.comparison?'Unadjusted log-rank p = '+result.comparison.p.toPrecision(4):'Log-rank comparison is not estimable.'].join('\n');
      canvas.hidden=false;canvas.setAttribute('aria-label',status.textContent);
      const ctx=canvas.getContext('2d'), end=Math.max(1,...result.strata.map(s=>s.lastMonth));
      const X=t=>45+655*t/end, Y=s=>225-200*s;
      ctx.clearRect(0,0,720,260);ctx.fillStyle='gray';ctx.fillText('100%',3,28);ctx.fillText('0%',10,226);ctx.fillText('0 months',45,247);ctx.fillText(end.toFixed(1)+' months',640,247);
      result.strata.forEach((s,i)=>{
        ctx.strokeStyle=i?'#d37820':'#3687db';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(X(0),Y(1));
        let previous=1;
        for(const step of s.steps){ctx.lineTo(X(step.t),Y(previous));ctx.lineTo(X(step.t),Y(step.s));previous=step.s;}
        ctx.lineTo(X(s.lastMonth),Y(previous));ctx.stroke();
      });save.disabled=false;
      await logRun('alteration-survival',{clinical:data[0],calls:data[1],cutoff,study:report.study},{included:result.included,excluded:result.excluded,strata:result.strata.map(({name,n,events,median})=>({name,n,events,median})),comparison:result.comparison},{fingerprintOnly:true,methodVersion:'alteration-km-logrank-v1',resultData:result,projectId});
    }catch(error){if(ticket===revision)status.textContent=error.message;}
  };
  save.onclick=()=>{if(report)download('alteration-survival.json',JSON.stringify(report,null,2));};
}
