// Anonymous local binary pipe. Only fixed control bytes leave this child.
import { readSync, writeSync } from 'node:fs';
import { ExtensionMaskError, extensionLimits, readExtensionMask, sameExtensionGrid }
  from '../web/lib/extension-masks.mjs';

const requireMatch = ok => { if (!ok) throw Error('comparison'); };
function read(length) {
  requireMatch(Number.isInteger(length) && length>0 && length<=extensionLimits.chunk);
  const data = Buffer.allocUnsafe(length);
  for (let pos=0; pos<length;) {
    const count = readSync(0,data,pos,length-pos,null);
    requireMatch(count>0);
    pos += count;
  }
  return data;
}

// Expected values arrive only after JavaScript has independently parsed its input.
function compare(result) {
  writeSync(1,'R');
  const expected = read(10*4 + 13*8);
  const fields = [Number(result.little),result.type,result.bits,...result.shape,
    result.code,result.offset,result.blocks,result.foreground?.length ?? 0];
  requireMatch(fields.every((x,i) => expected.readUInt32LE(4*i) === x));
  const affine = [0,1,2].map(i => [0,1,2,3].map(j => expected.readDoubleLE(40+8*(4*i+j))));
  requireMatch(sameExtensionGrid(result, {code:result.code,shape:result.shape,affine}));
  const volume = expected.readDoubleLE(136);
  requireMatch(volume>0 && Number.isFinite(volume) &&
    Math.abs(result.voxelVolumeMm3-volume) <= 1e-8*Math.max(1,volume));
  if (result.foreground) {
    const points = result.foreground;
    for (let i=0; i<points.length;) {
      const chunk = read(Math.min(extensionLimits.chunk,4*(points.length-i)));
      for (let j=0; j<chunk.length; j+=4) requireMatch(chunk.readUInt32LE(j)===points[i++]);
    }
  }
  writeSync(1,'C');
}

async function frame(mode,length,visit) {
  const prefix = mode==='U', headerOnly = mode!=='P';
  requireMatch(length>0 && length<=extensionLimits.stored && (!prefix || length===352));
  let left = length;
  function take() {
    const chunk = read(Math.min(left,extensionLimits.chunk));
    left -= chunk.length;
    return chunk;
  }
  const stream = new ReadableStream({
    pull(controller) { if (left) controller.enqueue(take()); else controller.close(); }
  },{highWaterMark:0});
  let result;
  try {
    result = await readExtensionMask(stream,{gzip:!prefix,headerOnly,storedBytes:length});
  } catch (error) {
    requireMatch(prefix && error instanceof ExtensionMaskError && error.message==='missingUnits' && left===0);
    writeSync(1,'U');
    return;
  }
  requireMatch(!prefix);
  if (headerOnly) {
    // Discard remaining compressed bytes without interpreting any labels.
    while (left) take();
    if (mode==='H') visit.length=0;
    requireMatch((mode==='H'||visit.length>0) && visit.length<198 &&
      visit.every(prior => sameExtensionGrid(prior,result)));
    visit.push(result);
  } else requireMatch(left===0);
  compare(result);
}

async function main() {
  let labels = false;
  const visit = [];
  for (;;) {
    const command = read(5);
    const mode = String.fromCharCode(command[0]), length=command.readUInt32LE(1);
    if (mode==='D' && !length) {
      writeSync(1,'D');
      return;
    }
    if (mode==='P') {
      labels = true;
      visit.length=0;
    }
    requireMatch(labels ? mode==='P' : ['U','H','V'].includes(mode));
    await frame(mode,length,visit);
  }
}

try { await main(); }
catch {
  process.exitCode = 1;
  try { writeSync(1,'F'); } catch { /* coordinator stopped */ }
}
