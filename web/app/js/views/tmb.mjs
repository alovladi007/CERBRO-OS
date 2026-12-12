import {pageHead, download, logRun} from '../ui.mjs';
import {store} from '../store.mjs';
import {burdenFromEligibleCalls} from '../../../lib/tmb.mjs';

export function render(main) {
  main.innerHTML=pageHead('Oncology','Tumour mutational burden','Calculate eligible somatic mutations per callable megabase for each assayed sample.')+
    '<form><label>Prefiltered, normalized MAF<input type="file" name="maf" required></label><label>Callable territory CSV or TSV (sample, callable_mb)<input type="file" name="territory" required></label><label>Assay, genome build and eligibility filters<textarea name="policy" required></textarea></label><p>Supply only eligible somatic calls from the stated callable regions and a single genome build. Include a territory row for every successfully assayed sample, including those with zero eligible calls. The calculator uses your upstream filtering policy.</p><button>Calculate burden</button></form><p role="status"></p><table></table><button data-save disabled>Export results</button>';
  const form=main.querySelector('form'),table=main.querySelector('table'),status=main.querySelector('[role=status]'),save=main.querySelector('[data-save]');
  let result,version=0;
  function reset(){version++;result=null;save.disabled=true;table.replaceChildren();status.textContent='';}
  form.oninput=reset;
  form.onsubmit=async e=>{
    e.preventDefault();reset();const ticket=version, projectId=store.project.id;
    try{
      const files=[form.elements.maf.files[0],form.elements.territory.files[0]];
      if(files.some(f=>!f || f.size>16000000))throw Error('Supply two files up to 16 MB each.');
      const [maf,territory]=await Promise.all(files.map(f=>f.text()));
      if(ticket!==version)return;
      result=burdenFromEligibleCalls(maf,territory,form.elements.policy.value);
      const header=table.createTHead().insertRow();
      for(const label of ['Sample','Eligible rows','Duplicates','Unique calls','Callable Mb','Mutations/Mb']){
        const cell=document.createElement('th');cell.textContent=label;header.append(cell);
      }
      const body=table.createTBody();
      for(const s of result.samples){
        const row=body.insertRow();
        for(const value of [s.sample,s.eligibleRows,s.duplicates,s.mutations,s.callableMb,s.mutationsPerMb.toFixed(3)])row.insertCell().textContent=value;
      }
      status.textContent=result.samples.length+' assayed samples.';save.disabled=false;
      await logRun('tumour-mutational-burden', {maf,territory,policy:form.elements.policy.value}, {assayedSamples:result.samples.length}, {fingerprintOnly:true, methodVersion:'eligible-somatic-calls-v1',resultData:result,projectId});
    }catch(error){if(ticket===version)status.textContent=error.message;}
  };
  save.onclick=()=>{if(result)download('tumour-mutational-burden.json',JSON.stringify(result,null,2));};
}
