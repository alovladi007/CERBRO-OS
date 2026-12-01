// Offline replay of two causal, linear decoder configurations on a common clock.
export function replayRecording(input) {
  const { channels, unit, rows, baseline, candidate, tolerance } = input;
  if (!Array.isArray(channels) || !channels.length || channels.length > 64 ||
      !channels.every(c => typeof c === 'string' && c.trim()) || new Set(channels).size !== channels.length)
    throw Error('Provide 1–64 unique channel names.');
  if (typeof unit !== 'string' || !unit.trim() || !Number.isFinite(tolerance) || tolerance < 0)
    throw Error('Specify the signal unit and a nonnegative output tolerance.');
  if (!Array.isArray(rows) || rows.length < 2 || rows.length > 100000 ||
      !rows.every((row, i) => Array.isArray(row) && row.length === channels.length + 1 &&
        row.every(Number.isFinite) && (!i || row[0] > rows[i-1][0])))
    throw Error('Rows require strictly increasing timestamps in ms and one finite value per channel.');
  function prepare(config) {
    if (!config || typeof config.version !== 'string' || !config.version.trim() ||
        !Number.isInteger(config.delaySamples) || config.delaySamples < 0 || config.delaySamples >= rows.length ||
        !Array.isArray(config.weights) || config.weights.length !== channels.length ||
        !config.weights.every(Number.isFinite)) throw Error('Check decoder version, sample delay and channel weights.');
    return index => config.weights.reduce((sum, weight, j) => sum + weight * rows[index-config.delaySamples][j+1], 0);
  }
  const reference = prepare(baseline), proposed = prepare(candidate);
  const start = Math.max(baseline.delaySamples, candidate.delaySamples);
  let peak = 0, squares = 0, worstMs = rows[start][0], failures = 0;
  const intervals = [];
  for (let i = start; i < rows.length; i++) {
    const difference = Math.abs(reference(i) - proposed(i));
    squares += difference ** 2;
    if (difference > peak) { peak = difference; worstMs = rows[i][0]; }
    if (difference > tolerance) {
      const last = intervals.at(-1);
      if (last && last.endIndex === i-1) { last.endIndex = i; last.endMs = rows[i][0]; }
      else intervals.push({ startIndex: i, endIndex: i, startMs: rows[i][0], endMs: rows[i][0] });
      failures++;
    }
  }
  if (!Number.isFinite(squares)) throw Error('Numerical range exceeded.');
  return { method: 'linear-replay-v1', baseline: baseline.version, candidate: candidate.version,
    compared: rows.length-start, warmupSkipped: start, peak, rms: Math.sqrt(squares/(rows.length-start)),
    worstMs, failures, intervals, passed: failures === 0 };
}
