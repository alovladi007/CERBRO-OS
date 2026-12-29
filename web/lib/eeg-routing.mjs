// Compare synchronized source and candidate streams with the frozen reliability rules.
// Arrays are channel-major. Positive delays indicate a later candidate signal.
const MARGIN = 8;
function differences(values) {
  const d = new Float64Array(values.length - 1);
  for (let i = 0; i < d.length; i++) d[i] = values[i + 1] - values[i];
  return d;
}

function score(x, y, lag) {
  let xx = 0, yy = 0, xy = 0, sx = 0, sy = 0;
  const n = x.length - 2 * MARGIN;
  for (let t = MARGIN; t < x.length - MARGIN; t++) {
    const a = x[t - lag], b = y[t];
    sx += a;
    sy += b;
    xx += a * a;
    yy += b * b;
    xy += a * b;
  }
  const vx = n * xx - sx * sx, vy = n * yy - sy * sy;
  if (vx <= 0 || vy <= 0) return 0;
  const r = (n * xy - sx * sy) / Math.sqrt(vx * vy);
  if (!Number.isFinite(r)) throw Error('Signal range exceeds the routing comparison limit.');
  return r;
}

export function compareRouting(reference, candidate) {
  const n = reference?.[0]?.length;
  if (!Array.isArray(reference) || !Array.isArray(candidate) || reference.length !== candidate.length ||
      !reference.length || reference.length > 16 || !Number.isInteger(n) || n < 20 || n > 8192 ||
      ![...reference, ...candidate].every(row =>
        (Array.isArray(row) || row instanceof Float64Array || row instanceof Float32Array) &&
        row.length === n && Array.from(row).every(v => Number.isFinite(v) && Math.abs(v) <= 1e9))) {
    throw Error('Use 1–16 synchronized channels with 20–8,192 finite samples each.');
  }
  const source = reference.map(differences);
  const assignments = candidate.map(row => {
    const y = differences(row);
    let best = -Infinity, second = -Infinity, channel, delay;
    for (let j = 0; j < source.length; j++) {
      for (let lag = -MARGIN; lag <= MARGIN; lag++) {
        const r = score(source[j], y, lag);
        if (r > best) {
          second = best;
          best = r;
          channel = j;
          delay = lag;
        } else if (r > second) second = r;
      }
    }
    return best >= 0.8 && best - second >= 0.05 ? {channel, delay} : null;
  });
  const claims = new Uint8Array(reference.length);
  for (const match of assignments) if (match) claims[match.channel]++;
  const mapping = assignments.map(pair => pair && claims[pair.channel] === 1 ? pair : null);
  if (mapping.includes(null)) return {mapping, rawRmse: null, correctedRmse: null};
  let raw = 0, corrected = 0;
  for (let j = 0; j < mapping.length; j++) {
    const {channel, delay} = mapping[j];
    for (let t = MARGIN; t < n - MARGIN; t++) {
      raw += (candidate[j][t] - reference[j][t]) ** 2;
      corrected += (candidate[j][t + delay] - reference[channel][t]) ** 2;
    }
  }
  const count = reference.length * (n - 2 * MARGIN);
  return {mapping, rawRmse: Math.sqrt(raw / count), correctedRmse: Math.sqrt(corrected / count)};
}
