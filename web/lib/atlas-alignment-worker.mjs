import {evidence as source} from './connectome-evidence.mjs';
import {evidence} from './atlas-alignment-evidence.mjs';
import {verifyAtlas,inputs,observed,omissions,randomize,protocol} from './atlas-alignment.mjs';

function matches(x,y) {
  if(typeof x==='number') return Number.isFinite(y)&&Math.abs(x-y)<=1e-12;
  if(x===null||typeof x!=='object')return x===y;
  return y!=null && typeof y==='object' && Array.isArray(x)===Array.isArray(y) &&
    Object.keys(x).length===Object.keys(y).length &&
    Object.keys(x).every(k=>Object.hasOwn(y,k)&&matches(x[k],y[k]));
}

self.onmessage=async({data:name})=>{
  try {
    if(!Object.hasOwn(inputs,name)||protocol!==evidence.protocol)throw Error();
    const atlas=source.studies[name+'-full'].atlas;
    const hash=await verifyAtlas(atlas,name);
    const ref=evidence.studies[name];
    if(hash!==ref.pin || ref.seed!==inputs[name].seed ||
      !matches(observed(atlas),ref.observed) || !matches(omissions(atlas),ref.omissions))throw Error();
    const {full}=randomize(atlas,ref.seed,9999,done=>self.postMessage({done}));
    if(!matches(full,ref.prefix))throw Error();
    self.postMessage({verified:true,name,hash,draws:9999});
  } catch {
    self.postMessage({error:true});
  }
};
