// Instrument filter design. Causal one-pole high pass and biquad notch.
// No rhythm classification or diagnostic thresholds.
export const CerbroSignal = (() => {
  function process({ signal, rate = 360, cutoff = 0.5, notch = 60, q = 25, interference = 0 }) {
    if (
      !Array.isArray(signal) ||
      signal.length < 32 ||
      signal.length > 200000 ||
      !signal.every((v) => Number.isFinite(v) && Math.abs(v) < 1e5) ||
      ![rate, cutoff, notch, q, interference].every(Number.isFinite) ||
      rate <= 0 ||
      rate > 100000 ||
      cutoff < 0 ||
      cutoff >= rate / 2 ||
      notch <= 0 ||
      notch >= rate / 2 ||
      q < 1 ||
      q > 1000 ||
      Math.abs(interference) > 100
    )
      throw Error("Use a valid finite trace with filter settings below half the sample rate.");
    const w = (2 * Math.PI * notch) / rate,
      alpha = Math.sin(w) / (2 * q),
      k = 2 * Math.cos(w);
    const hp = Math.exp((-2 * Math.PI * cutoff) / rate);
    let prior = signal[0],
      h1 = 0,
      h2 = 0,
      y1 = 0,
      y2 = 0;
    const rows = signal.map((x, i) => {
      const raw = x + interference * Math.sin(w * i);
      const h = cutoff ? hp * (h1 + raw - prior) : raw;
      const y = (h - k * h1 + h2 + k * y1 - (1 - alpha) * y2) / (1 + alpha);
      prior = raw;
      h2 = h1;
      h1 = h;
      y2 = y1;
      y1 = y;
      return [i / rate, raw, h, y];
    });
    const start = Math.min(Math.floor(signal.length / 3), Math.round(rate));
    function amplitude(j) {
      let c = 0,
        s = 0;
      for (let i = start; i < rows.length; i++) {
        c += rows[i][j] * Math.cos(w * i);
        s += rows[i][j] * Math.sin(w * i);
      }
      return (2 * Math.hypot(c, s)) / (rows.length - start);
    }
    const before = amplitude(1),
      after = amplitude(3);
    const rms = Math.sqrt(rows.slice(start).reduce((sum, row) => sum + row[3] ** 2, 0) / (rows.length - start));
    return {
      rows,
      before,
      after,
      rms,
      discarded: start,
      reduction: 20 * Math.log10(Math.max(before, 1e-12) / Math.max(after, 1e-12)),
    };
  }
  return { process };
})();
