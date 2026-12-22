// Local stdin receives center means only. Never print source arrays.
import { readFileSync } from 'node:fs';
import { layout, project } from '../web/lib/atlas-alignment.mjs';

function requireValid(condition) {
  if (!condition) throw new Error('Inconsistent center analysis');
}
const dot=(a,b)=>a.reduce((sum,v,k)=>sum+v*b[k],0);
const close=(x,y)=>requireValid(Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<1e-11);
function vector(actual,expected) {
  requireValid(actual.length===expected.length);
  actual.forEach((v,k)=>close(v,expected[k]));
}
const mean=xs=>xs.reduce((a,b)=>a+b)/xs.length;
const range=xs=>[Math.min(...xs),Math.max(...xs)];

function verify({n,maps,reports,projections}) {
  const index=layout(n/2);
  requireValid(maps.length===2);
  const projected=maps.map(centers=>{
    requireValid(centers.length===4);
    const complements=centers.map((_,i)=>{
      const others=centers.filter((_,j)=>i!==j);
      return Float64Array.from(others[0],(_,k)=>mean(others.map(x=>x[k])));
    });
    return [...centers,...complements].map(x=>project(x,index));
  });
  for (const method of ['raw','adjusted']) {
    const r=reports[method], expected=projections[method];
    const [x,y]=projected.map((group,m)=>group.map((p,i)=>{
      const a=method==='raw'?p.raw:p.residual;
      vector(a,expected[m][i]);
      return a;
    }));
    const equal=[], other=[], drop=[[],[],[],[]];
    for (let i=0;i<4;i++) {
      for (let j=0;j<4;j++) {
        const value=dot(x[i],y[j]);
        close(value,r.matrix[i][j]);
        if(i===j) equal.push(value);
        else {
          other.push(value);
          drop.forEach((v,k)=>{ if(k!==i&&k!==j) v.push(value); });
        }
      }
      close(dot(x[i],y[i+4]),r.heldEEG[i]);
      close(dot(y[i],x[i+4]),r.heldFMRI[i]);
    }
    requireValid(drop.every(row=>row.length===6));
    vector(range(drop.map(mean)),r.omissionRange);
    for (const [group,summary] of [[equal,r.same],[other,r.different]]) {
      vector(range(group),summary.limits);
      close(mean(group),summary.mean);
    }
  }
}
try {
  verify(JSON.parse(readFileSync(0,'utf8')));
  console.log('verified');
} catch {
  process.exitCode=1;
}
