// Both fits are exploratory. Each prediction uses a 4 ms history at 10 kHz.
import { report } from './mouse-model.mjs';

export function forecast(history, variant, lead) {
  const i = report.leads.indexOf(lead);
  if (!['original','pooled'].includes(variant) || i < 0 ||
      !Array.isArray(history) || history.length !== report.historyBins ||
      !Array.from(history).every(Number.isFinite)) throw Error('Invalid model or waveform history.');
  const weights = (variant === 'pooled' ? report.exploratoryPooled : report).weights[i];
  const last = history.at(-1);
  const result = weights.reduce((out, w, k) => out + w * (history[k] - last), last);
  if (!Number.isFinite(result)) throw Error('Prediction exceeded numeric range.');
  return result;
}

// Interactive demonstration only. No subject data bundled with the browser.
export function replay(variant, lead, shape) {
  if (!['pulse','oscillation'].includes(shape)) throw Error('Unknown synthetic demonstration.');
  const values = Array.from({length: 400}, (_, i) => {
    const t = i / 10;
    return shape === 'pulse'
      ? Math.exp(-(((t-16)/0.55)**2)) - 0.23*Math.exp(-(((t-18)/1.8)**2))
      : 0.7*Math.sin(t*0.6) + 0.15*Math.cos(t*2.5);
  });
  const points = [];
  for (let t = report.historyBins - 1; t + lead < values.length; t += report.strideBins) {
    points.push({ms:(t+lead)/10, actual:values[t+lead], persistence:values[t],
      predicted:forecast(values.slice(t-report.historyBins+1,t+1), variant, lead)});
  }
  const rmse = key => Math.sqrt(points.reduce((s,p)=>s+(p.actual-p[key])**2,0)/points.length);
  return {classification:'synthetic', variant, leadMs:lead/10, shape, points,
    rmse:rmse('predicted'), persistenceRmse:rmse('persistence')};
}
