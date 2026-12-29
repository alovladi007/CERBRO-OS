// Compact upper triangle in row order, excluding the diagonal.
import { parseCSV } from './csv.mjs';
export const byteLimit = 8 * 1024 * 1024;

export function edge(n,i,j) {
  if (![n,i,j].every(Number.isSafeInteger) || i===j || Math.min(i,j)<0 || Math.max(i,j)>=n)
    throw Error('Choose two different regions in this atlas.');
  const a=Math.min(i,j), b=Math.max(i,j);
  return a*(2*n-a-1)/2 + b-a-1;
}

export function neighbours(labels, values, i) {
  if (values.length !== labels.length*(labels.length-1)/2) throw Error('Incomplete matrix.');
  return labels.map((label,j)=>({label,j,value:i===j?null:values[edge(labels.length,i,j)]}))
    .filter(row=>row.j!==i).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)||a.j-b.j);
}

function dot(a,b) {
  let sum=0;
  for(let i=0;i<a.length;i++) sum+=a[i]*b[i];
  return sum;
}

// Modified Gram-Schmidt with reorthogonalization, including the intercept.
function remove(v, basis, message) {
  const initial=Math.sqrt(dot(v,v));
  for(let pass=0;pass<2;pass++) for(const q of basis) {
    const coef=dot(v,q);
    for(let i=0;i<v.length;i++) v[i]-=coef*q[i];
  }
  const norm=Math.sqrt(dot(v,v));
  if(!Number.isFinite(norm)||norm<=Math.max(initial*1e-10,1e-14)) throw Error(message);
  return v.map(x=>x/norm);
}

function estimate(rows, ids, regions, confounds) {
  if(ids.length<Math.max(20,confounds.length+12))
    throw Error('Keep at least 20 frames and 10 residual degrees of freedom in each half.');
  const column=idx=>Float64Array.from(ids,r=>rows[r][idx]);
  const basis=[];
  for(const v of [new Float64Array(ids.length).fill(1),Float64Array.from(ids),...confounds.map(column)])
    basis.push(remove(v,basis,'A confound is constant or dependent on other regressors.'));
  const signals=regions.map(c=>remove(column(c),basis,'A region has no usable residual variation.'));
  const values=[];
  for(let i=0;i<signals.length;i++) for(let j=i+1;j<signals.length;j++)
    values.push(Math.min(1,Math.max(-1,dot(signals[i],signals[j]))));
  return values;
}

export function connectivity(text) {
  if(typeof text!=='string'||new TextEncoder().encode(text).length>byteLimit) throw Error('Maximum file size is 8 MiB.');
  // Generic CSV import omits rows with no populated cells. Such a row in
  // a scan represents an unknown clock position, even with keep=0 elsewhere.
  const clean=text.replace(/\r\n?/g,'\n').replace(/\n$/,'');
  const rowError='Use plain column names, one frame per line and no empty rows. Keep censored frames with finite values and keep=0.';
  if(/["\x00]/.test(clean)) throw Error(rowError);
  let frameCount=0, start=0;
  for(let end=0;end<=clean.length;end++) {
    if(end!==clean.length && clean[end]!=='\n') continue;
    if(/^[\s,;|]*$/.test(clean.slice(start,end))) throw Error(rowError);
    if(start>0 && ++frameCount>5000) throw Error('Use at most 5,000 frames.');
    start=end+1;
  }
  const {headers,rows}=parseCSV(clean);
  if(rows.length!==frameCount) throw Error(rowError);
  const regions=[], confounds=[];
  let keep=-1;
  headers.forEach((h,i)=>{
    if(h==='keep') keep=i;
    else if(/^confound_[A-Za-z0-9_.-]{1,48}$/.test(h)) confounds.push(i);
    else if(/^roi_[A-Za-z0-9_.-]{1,48}$/.test(h)) regions.push(i);
    else throw Error('Name columns roi_name, confound_name or keep.');
  });
  if(regions.length<3 || regions.length>160 || confounds.length>24 || rows.length>5000)
    throw Error('Use 3–160 regions, up to 24 confounds and at most 5,000 frames.');
  const data=rows.map(row=>row.map(v=>{
    if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v)||!Number.isFinite(+v)||Math.abs(+v)>1e12)
      throw Error('All cells must be finite decimal measurements with magnitude at most 10¹².');
    return +v;
  }));
  if(keep>=0 && data.some(r=>![0,1].includes(r[keep]))) throw Error('Use 0 or 1 in keep.');
  const ids=data.map((_,i)=>i).filter(i=>keep===-1||data[i][keep]===1);
  const mid=Math.floor(data.length/2);
  const [a,b]=[ids.filter(i=>i<mid),ids.filter(i=>i>=mid)];
  const fit=idx=>estimate(data,idx,regions,confounds);
  const first=fit(a), second=fit(b), values=fit(ids);
  const differences=first.map((v,i)=>Math.abs(v-second[i]));
  return {schema:'cerbro-regional-correlation-v1',order:'upper triangle by row, diagonal excluded',
    method:'Residual Pearson correlation. Intercept, original frame index and supplied confounds fitted per interval.',
    labels:regions.map(i=>headers[i].slice(4)),confounds:confounds.map(i=>headers[i].slice(9)),
    frames:data.length,retained:ids.length,halves:[a.length,b.length],residualDf:ids.length-confounds.length-2,
    meanAbsoluteChange:differences.reduce((s,v)=>s+v,0)/differences.length,values,first,second};
}
