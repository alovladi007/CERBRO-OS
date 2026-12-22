// Process-local independent checks. No study rows are written to disk or stdout.
import {readFileSync} from 'node:fs';
const check=x=>{if(!x)throw Error('Cue mismatch');};
const close=(a,b)=>check(Math.abs(a-b)<1e-12);
const names=['deficit','switch','left','position'];

function verify({records,scopes}){
  for (const [person,run,seq,p] of records) {
    const others=records.filter(([id,k])=>id!==person&&k===run);
    const seen=[0,0];
    seq.forEach((cue,i)=>{
      const votes=[0,0];
      for(const [,,s] of others) if(s.length>i) votes[s[i]]++;
      const expected=[Number(seen[0]>seen[1]),Number(i>0&&seq[i-1]===0),0,Number(votes[1]>votes[0])];
      expected.forEach((v,j)=>check(v===p[j][i]));
      seen[cue]++;
    });
  }
  const groups={all:records, acquisition:records.filter(r=>[1,2].includes(r[1])),
    feedback:records.filter(r=>[3,4,5,6].includes(r[1]))};
  for(const [key,group] of Object.entries(groups)){
    const result=scopes[key];
    check(group.length===result.runs);
    check(group.reduce((n,r)=>n+r[2].length,0)===result.events);
    const schedules=new Set(group.filter(([person,,seq])=>group.some(([id,,s])=>
      id!==person&&seq.join('')===s.join(''))).map(row=>row[2].join('')));
    check(schedules.size===result.sharedSchedules);
    for(const [j,rule] of names.entries()){
      const expected=result.rules[rule], people=new Map(), counts=[[0,0],[0,0]];
      for(const [person,,seq,p] of group){
        if(!people.has(person))people.set(person,[0,0,0,0]);
        const stat=people.get(person);
        for(let t=0;t<seq.length;t++){
          const truth=seq[t], prediction=p[j][t];
          counts[truth][prediction]++;
          stat[truth]++;
          if(truth===prediction)stat[truth+2]++;
        }
      }
      check(people.size===81 && JSON.stringify(counts)===JSON.stringify(expected.confusion));
      const [[a,b],[c,d]]=counts;
      close(expected.accuracy,(a+d)/result.events);
      close(expected.balanced,(a/(a+b)+d/(c+d))/2);
      let mean=0;
      for(const [l,r,h,g] of people.values())mean+=(h/l+g/r)/2;
      close(expected.equalPerson,mean/people.size);
    }
  }
}
try {
  verify(JSON.parse(readFileSync(0,'utf8')));
  console.log('verified');
} catch {
  process.exitCode=1;
}
