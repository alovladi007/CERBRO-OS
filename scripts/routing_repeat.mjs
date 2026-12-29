// A single synchronous window at a time, received privately from routing_repeat.py.
// Do not write samples, source names or individual decisions to a file.
import {createInterface} from 'node:readline';
import {compareRouting} from '../web/lib/eeg-routing.mjs';
import {compareRepeat} from '../web/lib/routing-repeat.mjs';

const pairs=({mapping})=>mapping.map(item=>item?[item.channel,item.delay]:null);
try {
  for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})) {
    if (line.length>550000) throw Error();
    const bytes=Buffer.from(line,'base64');
    const samples=bytes.length/160;
    if(![2048,2560].includes(samples) || bytes.toString('base64')!==line) throw Error();
    const rows=Array.from({length:20},(_,row)=>{
      const v=new Float64Array(samples);
      for(let i=0;i<samples;i++) v[i]=bytes.readDoubleLE((row*samples+i)*8);
      return v;
    });
    const x=rows.slice(0,10),y=rows.slice(10);
    const result=[pairs(compareRouting(x,y)),pairs(compareRepeat(x,y))];
    process.stdout.write(JSON.stringify(result)+'\n');
  }
} catch {
  process.stderr.write('The independent comparison did not complete.\n');
  process.exitCode=1;
}
