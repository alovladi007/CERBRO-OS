// Each pilot experiment uses an entirely synthetic, bounded dataset. None is a
// trained foundation model, clinical predictor, or validated patient-level pipeline.
export const LABS = Object.freeze([
  ['signal-reliability','Neural Signal Reliability Lab','Signal residuals under injected artifacts','Compare clean and corrupted signals.','OpenNeuro · DANDI · BDSP','recording-replay'],
  ['multimodal','Multimodal Brain Intelligence Lab','Paired-modality association','Correlate two aligned synthetic modality features.','OpenNeuro · HCP · BIND (BDSP)','lab/regression'],
  ['digital-twin','Brain Digital Twin Lab','Held-out state calibration','Calibrate an affine state model and evaluate held-out error.','OpenNeuro · EBRAINS','twin-registry'],
  ['foundation','Brain Foundation Models Lab','Masked reconstruction baseline','Compare local interpolation with a training-mean baseline; no pretrained model.','OpenNeuro · DANDI','models'],
  ['bci','Brain–Computer Interface Lab','Held-out session decoder','Evaluate a fixed binary decoder under session shift.','OpenNeuro · PhysioNet','recording-replay'],
  ['epilepsy','Epilepsy and Seizure Research Lab','Event detection benchmark','Measure synthetic event detection sensitivity and precision.','OpenNeuro · TUH · BDSP','lab/signal'],
  ['sleep','Sleep and Circadian Neuroscience Lab','Sleep-stage agreement','Evaluate agreement on synthetic epoch labels.','OpenNeuro · NSRR · BDSP','lab/cohort'],
  ['pediatric','Pediatric Neuroscience Lab','Age-stratified residuals','Fit a synthetic age trend and inspect residuals by age band.','OpenNeuro · BCH (BDSP)','lab/regression'],
  ['critical-care','Neurocritical Care Lab','Low-amplitude epoch burden','Estimate the proportion of synthetic epochs below a specified threshold.','I-CARE (BDSP) · PhysioNet','lab/signal'],
  ['degeneration','Neurodegeneration Lab','Longitudinal change','Estimate within-subject decline slopes.','OpenNeuro · ADNI · OASIS','lab/survival'],
  ['stroke','Stroke and Neurovascular Lab','Biomarker discrimination','Compute rank-based AUC with ties on a synthetic cohort.','OpenNeuro · REGARDS (BDSP)','lab/ml'],
  ['oncology','Neuro-Oncology Lab','Segmentation overlap','Compute Dice and Jaccard overlap on synthetic binary masks.','TCIA · GDC','tmb'],
].map(([id,name,experiment,description,sources,route])=>Object.freeze({id,name,experiment,description,sources,route})));
export const LAB_METHOD_VERSION='synthetic-research-pilots-v1';
const mean = x => x.reduce((a,b)=>a+b,0)/x.length;
const sum = x => x.reduce((a,b)=>a+b,0);
const rmse=(x,y)=>Math.sqrt(mean(x.map((v,i)=>(v-y[i])**2)));
function fit(x,y) {
  const mx=mean(x),my=mean(y), slope=sum(x.map((v,i)=>(v-mx)*(y[i]-my)))/sum(x.map(v=>(v-mx)**2));
  return {slope,intercept:my-slope*mx};
}
const predict=(m,x)=>x.map(v=>m.intercept+m.slope*v);
const corr=(x,y)=>sum(x.map((v,i)=>(v-mean(x))*(y[i]-mean(y))))/Math.sqrt(sum(x.map(v=>(v-mean(x))**2))*sum(y.map(v=>(v-mean(y))**2)));
function binary(truth,pred) {
  let tp=0,tn=0,fp=0,fn=0;
  for(let i=0;i<truth.length;i++) { if(truth[i])pred[i]?tp++:fn++;else pred[i]?fp++:tn++; }
  return {tp,tn,fp,fn,sensitivity:tp/(tp+fn),specificity:tn/(tn+fp),precision:tp+fp?tp/(tp+fp):null,balancedAccuracy:(tp/(tp+fn)+tn/(tn+fp))/2};
}
function agreement(a,b) {
  const labels=[...new Set([...a,...b])], observed=mean(a.map((v,i)=>Number(v===b[i])));
  const expected=sum(labels.map(k=>a.filter(v=>v===k).length*b.filter(v=>v===k).length))/a.length**2;
  return {accuracy:observed,kappa:(observed-expected)/(1-expected)};
}
function auc(truth,score) {
  const p=score.filter((_,i)=>truth[i]), n=score.filter((_,i)=>!truth[i]);
  return sum(p.flatMap(x=>n.map(y=>x>y?1:x===y?.5:0)))/(p.length*n.length);
}
const experiments={
  'signal-reliability': c=>{
    const clean=[0,1,0,-1,0,1,0,-1], observed=clean.map((v,i)=>v+(i===2?c:i===6?-c:0));
    return {metrics:{rmse:rmse(clean,observed),peakAbsoluteResidual:Math.max(...clean.map((v,i)=>Math.abs(v-observed[i]))),artifactSamples:observed.filter((v,i)=>Math.abs(v-clean[i])>.5).length},series:{labels:clean.map((_,i)=>i),reference:clean,observed}};
  },
  'multimodal':c=>{
    const a=[1,2,3,4,5,6],b=a.map((v,i)=>2*v+c*(i%2?1:-1));
    return {metrics:{pearsonR:corr(a,b),pairedObservations:a.length},series:{labels:a,reference:a,observed:b}};
  },
  'digital-twin':c=>{
    const fitX=[0,1,2,3],fitY=[1,3,5,7],x=[4,5,6],pred=predict(fit(fitX,fitY),x),obs=pred.map((v,i)=>v+c*(i-1));
    return {metrics:{...fit(fitX,fitY),heldoutRMSE:rmse(obs,pred),heldoutN:x.length},series:{labels:x,reference:pred,observed:obs}};
  },
  'foundation':c=>{
    const train=[1,2,3,4],target=[6,8,10],left=[5,7,9],right=[7,9,11].map((v,i)=>v+c*(i===1?-2:2));
    const local=left.map((v,i)=>(v+right[i])/2),base=target.map(()=>mean(train));
    return {metrics:{meanBaselineRMSE:rmse(target,base),interpolationRMSE:rmse(target,local),maskedValues:target.length},series:{labels:[1,2,3],reference:target,observed:local}};
  },
  'bci':c=>{
    const truth=[0,0,0,1,1,1], scores=[-3,-2,-1,1,2,3].map(x=>x-c),pred=scores.map(v=>Number(v>0));
    return {metrics:binary(truth,pred),series:{labels:truth.map((_,i)=>i),reference:truth,observed:pred}};
  },
  'epilepsy':c=>{
    const truth=[0,1,0,0,1,0,1,0],score=[.1,.9,.2,.3,.85,.35,.75,.2].map((x,i)=>x+(truth[i]?-.2:.15)*c),pred=score.map(v=>Number(v>=.5));
    return {metrics:binary(truth,pred),series:{labels:truth.map((_,i)=>i),reference:truth,observed:pred}};
  },
  'sleep':c=>{
    const truth=[0,1,2,2,3,2,1,0],pred=truth.map((v,i)=>i<c?(v+1)%4:v);
    return {metrics:{...agreement(truth,pred),epochs:truth.length},series:{labels:truth.map((_,i)=>i),reference:truth,observed:pred}};
  },
  'pediatric':c=>{
    const x=[4,6,8,10,12,14],y=x.map((v,i)=>v*2+(i%2?c:-c)),m=fit(x,y),p=predict(m,x);
    return {metrics:{slope:m.slope,youngerRMSE:rmse(y.slice(0,3),p.slice(0,3)),olderRMSE:rmse(y.slice(3),p.slice(3))},series:{labels:x,reference:p,observed:y}};
  },
  'critical-care':c=>{
    const rms=[.1,.2,.4,.8,.3,1,.9,.2].map(v=>v/(1+c)),flag=rms.map(v=>Number(v<.25));
    return {metrics:{lowAmplitudeFraction:mean(flag),epochs:flag.length,threshold:0.25},series:{labels:rms.map((_,i)=>i),reference:rms.map(()=>.25),observed:rms}};
  },
  'degeneration':c=>{
    const time=[0,1,2],rows=[[30,29,28],[28,26,24],[26,25,24-c]],slopes=rows.map(y=>fit(time,y).slope);
    return {metrics:{meanSlope:mean(slopes),individualSlopes:slopes,subjects:rows.length},series:{labels:time,reference:time.map(()=>28),observed:time.map((_,i)=>mean(rows.map(y=>y[i])))}};
  },
  'stroke':c=>{
    const truth=[0,0,0,1,1,1],score=[.1,.2,.3,.4,.5,.6].map((v,i)=>v+(truth[i]?-.1:.05)*c);
    return {metrics:{auc:auc(truth,score),positiveExamples:3,negativeExamples:3},series:{labels:truth.map((_,i)=>i),reference:truth,observed:score}};
  },
  'oncology':c=>{
    const truth=[0,0,1,1,1,1,0,0],pred=truth.map((v,i)=>i>=2&&i<2+c?0:i>=6&&i<6+c?1:v),intersection=sum(truth.map((v,i)=>v*pred[i])),union=sum(truth.map((v,i)=>Number(Boolean(v||pred[i]))));
    return {metrics:{dice:2*intersection/(sum(truth)+sum(pred)),jaccard:intersection/union,intersection,union},series:{labels:truth.map((_,i)=>i),reference:truth,observed:pred}};
  },
};
export function runResearchPilot(id,challenge=0) {
  if(!Number.isInteger(challenge)||challenge<0||challenge>2||!Object.hasOwn(experiments,id)) throw Error('Unknown lab or invalid challenge (0–2).');
  const out=experiments[id](challenge);
  return {lab:id,challenge,methodVersion:LAB_METHOD_VERSION,classification:'synthetic',...out};
}
