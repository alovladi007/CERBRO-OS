// Independent directory census. Read only the pinned ZIP64 directory range.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync} from 'node:fs';
import {dirname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {evidence} from '../web/lib/dreyer-inventory-evidence.mjs';

function check(condition){if(!condition)throw Error('Unexpected directory');}

export function inspect(bytes) {
  check(bytes.length===167587 && createHash('sha256').update(bytes).digest('hex')===evidence.directorySha256);
  const magic=offset=>bytes.readUInt32LE(offset),word=offset=>bytes.readUInt16LE(offset);
  const tail=bytes.length-98;
  check(magic(tail)===0x06064b50 && magic(tail+56)===0x07064b50 && magic(tail+76)===0x06054b50);
  check(bytes.readBigUInt64LE(tail+32)===1167n && bytes.readBigUInt64LE(tail+40)===BigInt(tail));
  check(bytes.readBigUInt64LE(tail+48)+BigInt(bytes.length)===BigInt(evidence.archiveBytes));
  const counts={A:[],B:[],C:[]};
  let position=0, entries=0;
  while(position<tail){
    check(magic(position)===0x02014b50);
    const size=word(position+28), start=position+46;
    const name=bytes.toString('utf8',start,start+size);
    position=start+size+word(position+30)+word(position+32);
    entries++;
    if(!name.toLowerCase().endsWith('.gdf')) continue;
    const fields=name.split('/');
    check(fields.length===5 && fields[0]==='BCI Database' && fields[1]==='Signals');
    const [id,phase,kind]=fields[4].slice(0,-4).split('_');
    const section=id[0];
    check(Object.hasOwn(counts,section) && fields[2]==='DATA '+section && fields[3]===id);
    const known=kind==='baseline'?['CE','OE']:kind==='acquisition'?['R1','R2','R01','R02']:
      kind==='onlineT'?['R3','R4','R5','R6','R03','R04','R05','R06']:[];
    check(known.includes(phase));
    counts[section].push({id,kind});
  }
  check(position===tail && entries===evidence.entries);
  for(const [parts,expected] of [['ABC',evidence.distributed],['AB',evidence.benchmarkCandidates]]){
    const rows=Array.from(parts,c=>counts[c]).flat();
    const count=kind=>rows.filter(row=>row.kind===kind).length;
    check(new Set(rows.map(row=>row.id)).size===expected.identifiers);
    check(rows.length===expected.gdf && count('baseline')===expected.baseline);
    check(count('acquisition')===expected.acquisition && count('onlineT')===expected.feedback);
    check(rows.length-count('baseline')===expected.motorRuns);
    check(expected.missingMotorSlots===6*expected.identifiers-expected.motorRuns);
  }
  return entries;
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const filename=process.argv[2], info=lstatSync(filename), parent=realpathSync(dirname(filename));
    const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
    check(parent!==root && !parent.startsWith(root+sep) && !(lstatSync(parent).mode&0o077));
    check(info.isFile() && info.size===167587);
    console.log('Verified directory entries',inspect(readFileSync(filename)));
  }catch{
    console.error('Cannot verify the private directory range.');
    process.exitCode=1;
  }
}
