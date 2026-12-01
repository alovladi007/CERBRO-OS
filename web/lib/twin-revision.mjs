import { evaluateTwin } from './device-twin.mjs';

export async function registerTwin(channels) {
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > 64)
    throw Error('Provide 1–64 channel calibrations.');
  const fits = channels.map(evaluateTwin);
  const { device, firmware } = fits[0];
  if (fits.some(f => f.device !== device || f.firmware !== firmware || !f.passed))
    throw Error('Every channel must pass validation for the same device and firmware.');
  if (new Set(fits.map(f => f.channel)).size !== fits.length) throw Error('Duplicate channel.');
  const payload = { method: 'affine-multichannel-v1', channels };
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
  const revision = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  return { device, firmware, revision, fits, channels };
}

export function qualify(twin, run) {
  if (typeof run.session !== 'string' || !run.session.trim() || twin.fits.some(f =>
    [f.calibrationSession.trim(), f.validationSession.trim()].includes(run.session.trim())))
    throw Error('Use a fresh session for qualification.');
  if (run.device !== twin.device || run.firmware !== twin.firmware)
    throw Error('Device or firmware differs from the selected revision.');
  if (!Array.isArray(run.channels) || run.channels.length !== twin.fits.length)
    throw Error('Provide one reference and measurement trace per calibrated channel.');
  const traces = twin.fits.map(fit => {
    const trace = run.channels.find(c => c.name === fit.channel && c.unit === fit.unit);
    if (!trace || !Array.isArray(trace.rows) || !trace.rows.length || trace.rows.length > 100000)
      throw Error('Missing or invalid trace for ' + fit.channel);
    let failures = 0, peak = 0;
    const points = trace.rows.map((row,i) => {
      if (!Array.isArray(row) || row.length !== 3 || !row.every(Number.isFinite) || (i && row[0] <= trace.rows[i-1][0]))
        throw Error('Expected increasing [time ms, reference, measured] triples.');
      const [ms, x, measured] = row, predicted = fit.gain*x + fit.offset;
      const residual = measured - predicted;
      if (!Number.isFinite(residual)) throw Error('Numerical range exceeded.');
      const outside = x < fit.calibrationRange[0] || x > fit.calibrationRange[1];
      const failed = outside || Math.abs(residual) > fit.tolerance;
      if (failed) failures++;
      peak = Math.max(peak, Math.abs(residual));
      return { ms, predicted, measured, residual, outside, failed };
    });
    return { channel: fit.channel, unit: fit.unit, tolerance: fit.tolerance, peak, failures, points };
  });
  return { revision: twin.revision, session: run.session, passed: traces.every(t => !t.failures), traces };
}
