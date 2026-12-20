// Run with node scripts/atlas-alignment.mjs > report.json
import {evidence} from '../web/lib/connectome-evidence.mjs';
import {inputs,verifyAtlas,protocol,observed,omissions,randomize} from '../web/lib/atlas-alignment.mjs';

const studies={};
for(const [name,{seed}] of Object.entries(inputs)){
  const atlas=evidence.studies[name+'-full'].atlas;
  const pin=await verifyAtlas(atlas,name);
  studies[name]={pin,seed,observed:observed(atlas),omissions:omissions(atlas),
    ...randomize(atlas,seed,999999,n=>{if(n%100000===0)console.error(name,n);})};
}
console.log(JSON.stringify({schema:'cerbro-atlas-alignment-v1',protocol,doi:evidence.doi,
  attribution:evidence.attribution,license:evidence.license,studies},null,2));
