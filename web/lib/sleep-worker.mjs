import {openNight,spectrum} from './sleep-epoch.mjs';
import {summarizeNight} from './sleep-layout.mjs';

let night;
self.onmessage=async ({data})=>{
  try{
    if(data.files){
      night=await openNight(data.files);
      const {labels,group,recordSeconds,trailingSeconds}=night;
      self.postMessage({labels,group,recordSeconds,trailingSeconds,...summarizeNight(night)});
      return;
    }
    const {index,channel}=data;
    const {label,leads,retained,reason}=night.epoch(index);
    const samples=leads[channel].data;
    self.postMessage({index,channel,label,retained,reason,spans:leads.map(x=>x.span),samples,bands:spectrum(samples)},[samples.buffer]);
  }catch(error){
    night=null;
    self.postMessage({error:error.name==='Error'?error.message:'Unable to read the selected files.'});
  }
};
