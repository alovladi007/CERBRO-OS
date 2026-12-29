// Separate, sparse NIfTI-1 interoperability reader. No fallback in other research tools.
const KiB = 1024, MiB = KiB * KiB;
export const extensionLimits = Object.freeze({
  stored:32*MiB, chunk:8*KiB, expanded:512*MiB, offset:4*MiB, blocks:128, positives:1_000_000
});
const limits = extensionLimits;
const encodings = new Map([
  [2,[1,'getUint8']], [4,[2,'getInt16']], [8,[4,'getInt32']], [16,[4,'getFloat32']],
  [64,[8,'getFloat64']], [256,[1,'getInt8']], [512,[2,'getUint16']], [768,[4,'getUint32']],
  [1024,[8,'getBigInt64']], [1280,[8,'getBigUint64']]
]);

export class ExtensionMaskError extends Error {}
function need(ok,reason) {
  if (!ok) throw new ExtensionMaskError(reason);
}

// Compare all eight corners, including a basis step along singleton axes.
export function sameExtensionGrid(a,b) {
  if (a.code !== b.code || !a.shape.every((n,i) => n === b.shape[i])) return false;
  for (let corner=0; corner<8; corner++) {
    for (let i=0; i<3; i++) {
      let delta = a.affine[i][3] - b.affine[i][3];
      for (let j=0; j<3; j++) {
        if (corner & (1 << j)) delta += Math.max(1,a.shape[j]-1)*(a.affine[i][j]-b.affine[i][j]);
      }
      if (!Number.isFinite(delta) || Math.abs(delta) > .001) return false;
    }
  }
  return true;
}

function rotation(f,spacing) {
  const sign = f(76);
  const x=f(256), y=f(260), z=f(264);
  const remainder = 1 - (x*x + y*y + z*z);
  // Match the reference's three float32 epsilons near a half-turn.
  const w = Math.abs(remainder) < 3 * 2**-23 ? 0 : Math.sqrt(remainder);
  const norm = Math.hypot(w,x,y,z);
  need((sign === 1 || sign === -1) && Number.isFinite(norm) && norm>0, 'quaternion');
  const s = 2/(norm*norm);
  const columns = [spacing[0],spacing[1],spacing[2]*sign];
  return [
    [1-s*(y*y+z*z), s*(x*y-w*z), s*(x*z+w*y)],
    [s*(x*y+w*z), 1-s*(x*x+z*z), s*(y*z-w*x)],
    [s*(x*z-w*y), s*(y*z+w*x), 1-s*(x*x+y*y)]
  ].map((row,i) => row.map((v,j) => v*columns[j]).concat(f(268+i*4)));
}

function determinant([[a,b,c],[d,e,f],[g,h,i]]) {
  return a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g);
}

function geometry(shape,s16,f) {
  const spacing = [80,84,88].map(f);
  need(spacing.every(v => v >= .01 && v <= 100), 'spacing');
  const q = s16(252), s = s16(254), code = s || q;
  need(code && q >= 0 && q <= 5 && s >= 0 && s <= 5 && (!s || !q || s === q), 'space');
  const qform = q ? rotation(f,spacing) : null;
  const sform = s ? [280,296,312].map(p => [p,p+4,p+8,p+12].map(f)) : null;
  if (q && s) {
    need(sameExtensionGrid({shape,code,affine:qform},{shape,code,affine:sform}) &&
      Math.sign(determinant(qform)) === Math.sign(determinant(sform)), 'conflict');
  }
  const affine = sform || qform;
  need(affine.flat().every(Number.isFinite), 'affine');
  for (let j=0; j<3; j++) {
    const length = Math.hypot(...affine.map(row => row[j]));
    need(Math.abs(length-spacing[j]) <= .0001, 'spacing');
  }
  const volume = Math.abs(determinant(affine));
  need(Number.isFinite(volume) && volume > .0001*spacing[0]*spacing[1]*spacing[2], 'determinant');
  return {code, affine:Object.freeze(affine.map(Object.freeze)), voxelVolumeMm3:volume};
}

function fixedHeader(bytes) {
  const v = new DataView(bytes.buffer,bytes.byteOffset,352);
  const little = v.getInt32(0,true) === 348;
  const i = p => v.getInt16(p,little), f = p => v.getFloat32(p,little);
  need(v.getInt32(0,little) === 348 && v.getUint32(344) === 0x6e2b3100, 'format');
  const units = bytes[123] & 7, offset = f(108);
  if (units === 0 && offset === 352 && v.getUint32(348) === 0) throw new ExtensionMaskError('missingUnits');
  need(units === 2, 'units');
  need(bytes[348] && !bytes[349] && !bytes[350] && !bytes[351], 'flag');
  need(offset >= 368 && offset <= limits.offset && offset%16 === 0, 'offset');
  const shape = Object.freeze([42,44,46].map(i));
  need(i(40) === 3 && shape.every(n => n>0) &&
    [48,50,52,54].every(p => i(p) === 0 || i(p) === 1), 'dimensions');
  const type=i(70), bits=i(72), encoding = encodings.get(type);
  need(encoding && encoding[0]*8 === bits && [0,1].includes(f(112)) && f(116) === 0, 'encoding');
  const count = shape[0]*shape[1]*shape[2];
  const length = offset + count*encoding[0];
  need(Number.isSafeInteger(length) && length <= limits.expanded, 'size');
  return {little,type,bits,offset,shape,count,length,...geometry(shape,i,f)};
}

// A sequential input with no speculative reads for plain streams. Never call
// arrayBuffer() on a complete image. Every pull has a bound before inflation.
function storedSource(input,storedBytes,signal) {
  const blob = input instanceof Blob;
  const size = blob ? input.size : storedBytes;
  need(Number.isSafeInteger(size) && size > 0 && size <= limits.stored, 'storedSize');
  const reader = blob ? null : input.getReader();
  let used=0, lastFour=0, ended=false, stopping;
  function stop() {
    return stopping ??= (async () => {
      if (!ended && reader) await reader.cancel().catch(()=>{});
      reader?.releaseLock();
      ended = true;
    })();
  }
  const stream = new ReadableStream({
    async pull(out) {
      signal?.throwIfAborted();
      const item = blob ?
        (used === size ? {done:true} :
          {value:new Uint8Array(await input.slice(used,used+limits.chunk).arrayBuffer())}) :
        await reader.read();
      if (item.done) {
        need(used === size, 'storedLength');
        ended = true;
        out.close();
        return;
      }
      const bytes = item.value;
      need(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= limits.chunk &&
        used+bytes.length <= size, 'storedLength');
      used += bytes.length;
      for (let i=Math.max(0,bytes.length-4); i<bytes.length; i++) {
        lastFour = (lastFour >>> 8) | (bytes[i] << 24);
      }
      out.enqueue(bytes);
    },
    cancel:stop
  },{highWaterMark:0});
  return {stream, stop, complete:gzipLength =>
    need(ended && used === size && (gzipLength === null || (lastFour>>>0) === gzipLength), 'trailer')};
}

function cursor(reader,signal) {
  let bytes = new Uint8Array(), start = 0;
  return {
    async exact(target) {
      for (let n=0; n<target.length;) {
        signal?.throwIfAborted();
        if (start === bytes.length) {
          const part = await reader.read();
          need(!part.done && part.value?.length, 'truncated');
          bytes = part.value;
          start = 0;
        }
        const count = Math.min(target.length-n,bytes.length-start);
        target.set(bytes.subarray(start,start+count),n);
        n += count;
        start += count;
      }
    },
    async end() {
      need(start === bytes.length && (await reader.read()).done, 'excessPayload');
    }
  };
}

async function header(stream) {
  const raw = new Uint8Array(352);
  await stream.exact(raw);
  const h = fixedHeader(raw);
  const descriptor = new Uint8Array(8), fields = new DataView(descriptor.buffer);
  const scratch = new Uint8Array(Math.min(64*KiB,h.offset-352));
  let remaining=h.offset-352, blocks=0;
  while (remaining) {
    need(++blocks <= limits.blocks && remaining >= 16, 'blockCount');
    await stream.exact(descriptor);
    const size = fields.getInt32(0,h.little), code = fields.getInt32(4,h.little);
    need(size >= 16 && size <= remaining && size%16 === 0 && code >= 0, 'framing');
    for (let left=size-8; left>0;) {
      const take = Math.min(left,scratch.length);
      await stream.exact(scratch.subarray(0,take));
      left -= take;
    }
    remaining -= size;
  }
  return Object.freeze({...h,blocks});
}

// All-zero bit patterns mean zero for every supported type. Nonzero slabs
// go through the exact typed reader, including every floating-point label.
function allZero(bytes) {
  const words = new Uint32Array(bytes.buffer,0,bytes.length>>>2);
  for (let i=0; i<words.length; i++) if (words[i]) return false;
  for (let i=words.length*4; i<bytes.length; i++) if (bytes[i]) return false;
  return true;
}

async function foreground(stream,h) {
  const [width,get] = encodings.get(h.type);
  const slab = new Uint8Array(Math.min(MiB,h.count*width)), view = new DataView(slab.buffer);
  const points = new Uint32Array(Math.min(limits.positives,h.count));
  const int64 = h.type === 1024 || h.type === 1280;
  const zero = int64 ? 0n : 0, one = int64 ? 1n : 1;
  let n=0;
  for (let base=0; base<h.count; base+=slab.length/width) {
    const bytes = slab.subarray(0,Math.min(slab.length,(h.count-base)*width));
    await stream.exact(bytes);
    if (allZero(bytes)) continue;
    for (let i=0; i<bytes.length; i+=width) {
      const value = view[get](i,h.little);
      if (value === zero) continue;
      need(value === one, 'nonbinary');
      need(n < points.length, 'foregroundLimit');
      points[n++] = base+i/width;
    }
  }
  await stream.end();
  need(n>0 && n<h.count, 'emptyOrFilled');
  return points.subarray(0,n);
}

/**
 * A Blob, or an exact-length ReadableStream of Uint8Array chunks of at most
 * 8 KiB. The header-only operation deliberately cannot certify the payload.
 * Use in a dedicated local worker. No source identifiers enter this module.
 */
export async function readExtensionMask(input,{gzip=true,storedBytes,headerOnly=false,signal}={}) {
  signal?.throwIfAborted();
  need(typeof gzip === 'boolean' && typeof headerOnly === 'boolean', 'options');
  need(!gzip || typeof DecompressionStream === 'function', 'gzipUnavailable');
  let source, reader;
  const cancel = () => { reader?.cancel().catch(()=>{}); source?.stop().catch(()=>{}); };
  try {
    source = storedSource(input,storedBytes,signal);
    const stream = gzip ? source.stream.pipeThrough(new DecompressionStream('gzip')) : source.stream;
    reader = stream.getReader();
    signal?.addEventListener('abort',cancel,{once:true});
    const scan = cursor(reader,signal);
    const grid = await header(scan);
    signal?.throwIfAborted();
    if (headerOnly) return grid;
    const points = await foreground(scan,grid);
    source.complete(gzip ? grid.length : null);
    signal?.throwIfAborted();
    return Object.freeze({...grid,foreground:points});
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof ExtensionMaskError) throw error;
    throw new ExtensionMaskError('invalidStream');
  } finally {
    signal?.removeEventListener('abort',cancel);
    if (reader) {
      await reader.cancel().catch(()=>{});
      reader.releaseLock();
    }
    if (source) await source.stop();
  }
}
