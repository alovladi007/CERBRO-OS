// EDF and continuous EDF+ on a shared sample clock. Timestamps are milliseconds.
export function readEdf(buffer, { select, includeAverage = false, includeEvents = false } = {}) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const ascii = new TextDecoder('ascii');
  const field = (offset, length) => ascii.decode(bytes.subarray(offset, offset + length)).trim();
  function numeric(value, label) {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) || !Number.isFinite(Number(value)))
      throw Error('Invalid EDF ' + label);
    return Number(value);
  }
  if (bytes.length < 256 || field(0, 8) !== '0') throw Error('Expected a 16-bit EDF recording.');
  const format = field(192, 44);
  if (format.startsWith('EDF+D')) throw Error('Discontinuous EDF+ requires segmented replay.');
  const plus = format.startsWith('EDF+C');
  const count = numeric(field(252, 4), 'signal count');
  const header = numeric(field(184, 8), 'header size');
  if (!Number.isInteger(count) || count < 1 || header !== 256 * (count + 1) || header > bytes.length)
    throw Error('Invalid EDF signal header.');
  const duration = numeric(field(244, 8), 'record duration');
  if (duration <= 0) throw Error('Record duration must be positive.');
  let cursor = 256;
  function column(width) {
    const values = Array.from({ length: count }, (_, i) => field(cursor + i * width, width));
    cursor += width * count;
    return values;
  }
  const labels = column(16);
  column(80);
  const units = column(8), pmin = column(8), pmax = column(8), dmin = column(8), dmax = column(8);
  column(80);
  const sizes = column(8).map(s => numeric(s, 'samples per record'));
  if (sizes.some(n => !Number.isInteger(n) || n < 1)) throw Error('Invalid sample count.');
  let stride = 0, annotationOffset = -1, annotationBytes = 0;
  let signals = [];
  for (let i = 0; i < count; i++) {
    const offset = stride;
    stride += sizes[i] * 2;
    if (plus && labels[i] === 'EDF Annotations') {
      if (annotationOffset < 0) { annotationOffset = offset; annotationBytes = sizes[i] * 2; }
      continue;
    }
    const lo = numeric(dmin[i], 'digital minimum'), hi = numeric(dmax[i], 'digital maximum');
    const low = numeric(pmin[i], 'physical minimum'), high = numeric(pmax[i], 'physical maximum');
    if (hi <= lo || lo < -32768 || hi > 32767 || !Number.isInteger(lo) || !Number.isInteger(hi) || high === low)
      throw Error('Invalid channel calibration.');
    signals.push({ name: labels[i], unit: units[i], samples: sizes[i], offset, lo, low, scale: (high-low)/(hi-lo) });
  }
  const records = (bytes.length-header)/stride, declared = numeric(field(236, 8), 'record count');
  if (!Number.isInteger(records) || records < 1 || (declared !== -1 && declared !== records))
    throw Error('Record count and payload length disagree.');
  const first = signals[0];
  if (!first || signals.length > 64 || !first.unit || signals.some(s => !s.name || s.samples !== first.samples || s.unit !== first.unit) ||
      new Set(signals.map(s => s.name)).size !== signals.length)
    throw Error('Replay requires unique labels, matching sampling rates and one shared physical unit.');
  // Validate every channel above, but materialize only the requested columns.
  // A full 64-channel baseline exceeds the twin's row budget.
  const allSignals = signals;
  if (select !== undefined) {
    if (!Array.isArray(select) || !select.length || new Set(select).size !== select.length)
      throw Error('Expected a nonempty list of unique EDF labels.');
    signals = select.map(name => signals.find(s => s.name === name));
    if (signals.some(s => !s)) throw Error('Requested EDF channel is missing.');
  }
  const samples = records * first.samples;
  if (samples < 2 || samples > 100000 || samples * signals.length > 240000)
    throw Error('Replay accepts 2–100,000 frames and at most 240,000 channel values.');
  if (plus && annotationOffset < 0) throw Error('Missing EDF+ record clock.');
  if (includeEvents && (!plus || labels.filter(s => s==='EDF Annotations').length !== 1))
    throw Error('Expected a single continuous EDF+ annotation channel.');
  const events = [];
  const rows = [], average = includeAverage ? new Float64Array(samples) : null;
  let origin = 0;
  for (let r = 0; r < records; r++) {
    const start = header + r * stride;
    if (plus) {
      const pos = start + annotationOffset;
      const clock = /^([+-](?:\d+(?:\.\d*)?|\.\d+))\x14\x14\x00/.exec(ascii.decode(bytes.subarray(pos, pos + Math.min(annotationBytes, 128))));
      if (!clock) throw Error('Invalid EDF+ record clock.');
      if (includeEvents) {
        // Strict single-label timed annotations. Reject unknown shapes, never render their text.
        const tail = ascii.decode(bytes.subarray(pos+clock[0].length,pos+annotationBytes));
        for (const entry of tail.split('\x00')) {
          if (!entry) continue;
          const match = /^([+-]\d+(?:\.\d+)?)\x15(\d+(?:\.\d+)?)\x14([^\x00-\x1f]{1,128})\x14$/.exec(entry);
          if (!match || events.length >= 10000 || !Number.isFinite(+match[1]+ +match[2]))
            throw Error('Invalid or unsupported EDF+ event.');
          events.push({onset:+match[1],duration:+match[2],label:match[3]});
        }
      }
      if (!r) origin = Number(clock[1]);
      if (Math.abs(Number(clock[1]) - (origin + r*duration)) > 1e-8)
        throw Error('EDF+ record clock is discontinuous.');
    }
    for (let j = 0; j < first.samples; j++) {
      const time = 1000 * (origin + duration * (r + j / first.samples));
      const value = s => s.low + (view.getInt16(start + s.offset + 2*j, true) - s.lo)*s.scale;
      if (average) average[rows.length] = allSignals.reduce((sum,s) => sum+value(s),0)/allSignals.length;
      rows.push([time, ...signals.map(value)]);
    }
  }
  const weights = signals.map((_, i) => Number(i === 0));
  return { ...(includeEvents ? {events} : {}), ...(average ? {average} : {}), channels: signals.map(s => s.name), unit: first.unit, rows, tolerance: 0,
    baseline: { version: 'reference', delaySamples: 0, weights },
    candidate: { version: 'candidate', delaySamples: 0, weights: [...weights] } };
}
