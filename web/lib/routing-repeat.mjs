// Experimental comparator in docs/EEG-ROUTING-REPEAT-PLAN.md.
// Positive delay means that the candidate follows the reference. No stream is modified.
const trim=8;
const uniqueMargin=1e-12;

function derivatives(rows,n) {
  const result=[];
  for(const values of rows) {
    if(!(Array.isArray(values) || values instanceof Float64Array || values instanceof Float32Array) ||
      values.length!==n) throw Error('Expected synchronized, equal-length channel rows.');
    const row=new Float64Array(n-1);
    for(let i=0;i<n;i++) {
      const x=values[i];
      if(!Number.isFinite(x) || Math.abs(x)>1e9) throw Error('Expected bounded finite samples.');
      if(i) row[i-1]=x-values[i-1];
    }
    result.push(row);
  }
  return result;
}

// Center before scoring. Subtract the first difference first so a constant derivative
// has exactly zero variance, including for representable noninteger step sizes.
function centered(values,start,length,out) {
  const offset=values[start];
  let total=0;
  for(let i=0;i<length;i++) total+=values[start+i]-offset;
  const mean=total/length;
  let squares=0;
  for(let i=0;i<length;i++) {
    const v=values[start+i]-offset-mean;
    out[i]=v;
    squares+=v*v;
  }
  // Keep the product of the two sums of squares representable for tiny voltage scales.
  if(squares<1e-120) {
    let peak=0;
    for(let i=0;i<length;i++) peak=Math.max(peak,Math.abs(out[i]));
    if(!peak) return 0;
    squares=0;
    for(let i=0;i<length;i++) {
      out[i]/=peak;
      squares+=out[i]*out[i];
    }
  }
  return squares;
}

function dot(a,b,n) {
  let s0=0,s1=0,s2=0,s3=0,i=0;
  for(;i+3<n;i+=4) {
    s0+=a[i]*b[i];
    s1+=a[i+1]*b[i+1];
    s2+=a[i+2]*b[i+2];
    s3+=a[i+3]*b[i+3];
  }
  for(;i<n;i++) s0+=a[i]*b[i];
  return (s0+s1)+(s2+s3);
}

function winners(source,targets,active,first,samples,scratch) {
  // Derivatives through first + samples - 2 stay inside this part. The
  // difference straddling each quarter boundary is used only on the full pass.
  const length=samples-1-2*trim, start=first+trim;
  const scores=active.map(index=>{
    const values=scratch[index+1];
    return {values,energy:centered(targets[index],start,length,values),
      best:-Infinity,second:-Infinity,channel:-1,delay:0};
  });
  const reference=scratch[0];
  for(let channel=0;channel<source.length;channel++) {
    for(let delay=-trim;delay<=trim;delay++) {
      // Each source and lag is centered once for all active candidate channels.
      const energy=centered(source[channel],start-delay,length,reference);
      for(const row of scores) {
        const r=energy && row.energy?dot(reference,row.values,length)/Math.sqrt(energy*row.energy):0;
        if(r>row.best) {
          row.second=row.best;
          row.best=r;
          row.channel=channel;
          row.delay=delay;
        } else if(r>row.second) row.second=r;
      }
    }
  }
  return scores;
}

const residual=r=>1-Math.min(1,Math.max(0,r))**2;
function passes({best,second}) {
  const other=residual(second);
  return best>=.80 && other>1e-12 && other-residual(best)>=.20*other;
}

export function compareRepeat(reference,candidate) {
  const n=reference?.[0]?.length;
  if(!Array.isArray(reference) || !Array.isArray(candidate) || reference.length!==candidate.length ||
    !reference.length || reference.length>16 || !Number.isInteger(n) || n<80 || n>8192 || n%4!==0)
    throw Error('Use 1–16 synchronized channels, 80–8,192 samples per channel divisible by four.');
  const source=derivatives(reference,n),targets=derivatives(candidate,n);
  const scratch=Array.from({length:source.length+1},()=>new Float64Array(n-1-2*trim));
  const indices=source.map((_,i)=>i);
  const full=winners(source,targets,indices,0,n,scratch);
  let active=indices.filter(i=>passes(full[i]));
  const votes=new Uint8Array(source.length),quarter=n/4;
  for(let part=0;part<4 && active.length;part++) {
    const local=winners(source,targets,active,part*quarter,quarter,scratch);
    const next=[];
    for(let k=0;k<active.length;k++) {
      const i=active[k],winner=local[k];
      if(winner.best>0 && winner.best-winner.second>uniqueMargin &&
        winner.channel===full[i].channel && winner.delay===full[i].delay) votes[i]++;
      // Once three agree, or two disagree, another quarter cannot change this decision.
      if(votes[i]<3 && votes[i]+3-part>=3) next.push(i);
    }
    active=next;
  }
  const claims=new Uint8Array(source.length);
  for(const i of indices) if(votes[i]>=3) claims[full[i].channel]++;
  const mapping=full.map(({channel,delay},i)=>votes[i]>=3 && claims[channel]===1?{channel,delay}:null);
  return {mapping};
}
