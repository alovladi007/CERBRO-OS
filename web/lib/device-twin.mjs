// Calibrate a single-channel affine transfer function against synchronized bench pairs.
function samples(record) {
  if (!record || typeof record.session !== 'string' || !record.session.trim() ||
      !Array.isArray(record.pairs) || record.pairs.length < 3 || record.pairs.length > 100000 ||
      !record.pairs.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
    throw Error('Each session needs an identifier and 3–100,000 finite input/output pairs.');
  }
  return record.pairs;
}

export function evaluateTwin(input) {
  const { device, firmware, channel, unit, calibration, validation, tolerance } = input;
  if (![device, firmware, channel, unit].every(s => typeof s === 'string' && s.trim()))
    throw Error('Identify the device, firmware, channel, and measurement unit.');
  if (!Number.isFinite(tolerance) || tolerance < 0) throw Error('Enter a finite nonnegative tolerance.');
  const train = samples(calibration), test = samples(validation);
  if (calibration.session.trim() === validation.session.trim()) throw Error('Supply separate calibration and validation sessions.');
  const mean = i => train.reduce((sum, p) => sum + p[i], 0) / train.length;
  const xMean = mean(0), yMean = mean(1);
  let variance = 0, covariance = 0, min = Infinity, max = -Infinity;
  for (const [x, y] of train) {
    variance += (x - xMean) ** 2;
    covariance += (x - xMean) * (y - yMean);
    min = Math.min(min, x); max = Math.max(max, x);
  }
  if (!variance) throw Error('Calibration inputs must vary.');
  const gain = covariance / variance, offset = yMean - gain * xMean;
  let sumSquared = 0, peak = 0, outsideRange = 0, worstIndex = 0;
  test.forEach(([x, y], index) => {
    const error = Math.abs(gain * x + offset - y);
    sumSquared += error ** 2;
    if (error > peak) { peak = error; worstIndex = index; }
    if (x < min || x > max) outsideRange++;
  });
  const rms = Math.sqrt(sumSquared / test.length);
  if (![gain, offset, rms, peak].every(Number.isFinite)) throw Error('Numerical range exceeded.');
  return { method: 'affine-channel-v1', device, firmware, channel, unit, gain, offset,
    calibrationSession: calibration.session, validationSession: validation.session,
    calibrationCount: train.length, validationCount: test.length, calibrationRange: [min, max],
    tolerance, rms, peak, worstIndex, outsideRange, passed: outsideRange === 0 && peak <= tolerance };
}
