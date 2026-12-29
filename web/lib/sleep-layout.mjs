// Sample addressing for the first three 100 Hz channels of the two approved layouts.
// Each EDF record contains all the samples of a channel before the next channel begins.
const require=(condition,message)=>{if(!condition)throw Error(message);};
export function recordReader(view,seconds,records,counts,gains) {
  require(view instanceof DataView && [10,30,60].includes(seconds) &&
    Number.isInteger(records) && records*seconds>=30 && records*seconds<=86400,'Unexpected EDF layout.');
  require(Array.isArray(counts) && counts.length>=3 && counts.length<=16 &&
    counts.every((n,i)=>Number.isSafeInteger(n) && n>0 && (i>=3 || n===100*seconds)),'Unexpected channel width.');
  const stride=counts.reduce((a,b)=>a+b,0);
  require(Number.isSafeInteger(stride) && stride*records*2===view.byteLength,'Incomplete recording.');
  require(gains.length===3 && gains.every(([scale,offset])=>
    Number.isFinite(scale) && Number.isFinite(offset) && scale>0),'Invalid physical units.');
  const epochs=Math.floor(records*seconds/30), trailingSeconds=records*seconds%30;
  const per=100*seconds;
  function read(index) {
    require(Number.isInteger(index) && index>=0 && index<epochs,'Epoch outside recording.');
    return gains.map(([scale,offset],lead)=>{
      const data=new Float64Array(3000);
      let low=Infinity,high=-Infinity;
      for(let at=0;at<data.length;){
        const sample=3000*index+at;
        const position=sample%per;
        const base=Math.floor(sample/per)*stride+lead*per+position;
        const chunk=Math.min(per-position,data.length-at);
        for(let j=0;j<chunk;j++){
          const value=view.getInt16(2*(base+j),true)*scale+offset;
          low=Math.min(low,value); high=Math.max(high,value);
          data[at++]=value;
        }
      }
      const span=high-low;
      require(Number.isFinite(span),'Nonfinite signal.');
      return {data,span,passed:span>=1-1e-9 && span<=1000+1e-9};
    });
  }
  return {epochs,trailingSeconds,read};
}

export function classifyEpoch(label,leads){
  if(label==='?')return 'unknown';
  if(label==='M')return 'movement';
  require(['W','1','2','3','4','R'].includes(label) && leads.length===3,'Invalid sleep epoch.');
  return leads.every(x=>x.passed)?'retained':'amplitude';
}

export function summarizeNight({labels,epoch}){
  const totals={retained:0,movement:0,unknown:0,amplitude:0};
  const reasons=labels.map((label,index)=>{
    const row=epoch(index);
    require(row.label===label && Object.hasOwn(totals,row.reason),'Unexpected epoch result.');
    totals[row.reason]++;
    return row.reason;
  });
  const changes=labels.reduce((n,label,i)=>n+Number(i>0 && labels[i-1]!==label),0);
  return {totals,reasons,changes};
}
