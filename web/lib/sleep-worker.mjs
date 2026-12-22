import {openNight,spectrum} from './sleep-epoch.mjs';

let night;
self.onmessage=async ({data})=>{
  try{
    if(data.files){
      night=await openNight(data.files);
      self.postMessage({labels:night.labels});
      return;
    }
    const {index,channel}=data;
    const {label,leads,retained}=night.epoch(index);
    const samples=leads[channel].data;
    self.postMessage({index,channel,label,retained,spans:leads.map(x=>x.span),samples,bands:spectrum(samples)},[samples.buffer]);
  }catch(error){self.postMessage({error:error.message});}
};
