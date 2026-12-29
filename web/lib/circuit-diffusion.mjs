// Dimensionless group-graph experiment, see docs/CIRCUIT-DIFFUSION-PLAN.md.
// Storage is source-major throughout: column i of the mathematical matrix
// occupies the contiguous block [i * n, (i + 1) * n) in memory.
import {inputs, sampler, verifyAtlas} from './atlas-alignment.mjs';
import {evidence} from './connectome-evidence.mjs';

export const protocol = '11e57790d7db917c3b0b80608a7c07319777afd9';
export const times = Object.freeze([0, 0.25, 1, 4, 16]);
const seeds = {desikan: 76091, destrieux: 76093};
const modalities = ['alpha', 'fmri'];
const graphs = new WeakMap(), circuits = new WeakMap();
const requireValue = (ok, message) => { if (!ok) throw new Error(message); };
const validNode = (i,n) => Number.isInteger(i) && i >= 0 && i < n;

// The generic graph interface supports small independent control problems.
// The public study interface below only accepts the two pinned maps.
export function walkGraph(n, edges) {
  requireValue(Number.isInteger(n) && n >= 2 && n <= 256 &&
    Array.isArray(edges) && edges.length === n*(n-1)/2, 'Invalid graph dimensions');
  const kernel = new Float64Array(n*n), degrees = new Float64Array(n);
  let positive = 0, k = 0;
  for (let i=0; i<n; i++) for (let j=i+1; j<n; j++) {
    const weight = edges[k++];
    requireValue(Number.isFinite(weight), 'Nonfinite edge');
    if (weight <= 0) continue;
    kernel[i*n+j] = kernel[j*n+i] = weight;
    degrees[i] += weight;
    degrees[j] += weight;
    positive++;
  }
  for (let i=0; i<n; i++) {
    requireValue(Number.isFinite(degrees[i]) && degrees[i] > 0, 'Isolated parcel or invalid degree');
    for (let j=0; j<n; j++) kernel[i*n+j] /= degrees[i];
  }
  const graph = Object.freeze({n, positive});
  graphs.set(graph,kernel);
  return graph;
}

function propagate(graph,source,horizons) {
  const kernel = graphs.get(graph);
  requireValue(kernel, 'Missing transition kernel');
  const {n} = graph;
  requireValue(validNode(source,n), 'Unknown source parcel');
  const coefficient = horizons.map(t=>Math.exp(-t));
  const mixture = horizons.map(()=>new Float64Array(n));
  let previous = new Float64Array(n), next = new Float64Array(n);
  previous[source] = 1;
  for (let k=0; k<=96; k++) {
    for (let h=0; h<horizons.length; h++) {
      const c = coefficient[h], result = mixture[h];
      for (let j=0; j<n; j++) result[j] += c * previous[j];
      coefficient[h] *= horizons[h] / (k+1);
    }
    if (k === 96) break;
    next.fill(0);
    for (let i=0; i<n; i++) {
      const mass = previous[i], offset = i*n;
      if (mass === 0) continue;
      for (let j=0; j<n; j++) next[j] += mass * kernel[offset+j];
    }
    [previous, next] = [next, previous];
  }
  for (const row of mixture) {
    let sum = 0;
    for (const p of row) {
      requireValue(Number.isFinite(p) && p >= 0, 'Invalid diffusion probability');
      sum += p;
    }
    requireValue(Math.abs(sum - 1) <= 1e-10, 'Probability mass not conserved');
  }
  return mixture;
}

export function walk(graph,source,t) {
  requireValue(Number.isFinite(t) && t >= 0 && t <= 16, 'Outside the verified time interval');
  return Array.from(propagate(graph,source,[t])[0]);
}

export async function loadCircuit(name) {
  requireValue(Object.hasOwn(seeds,name) && typeof name === 'string', 'Unknown parcellation');
  const atlas = structuredClone(evidence.studies[name+'-full'].atlas);
  const pin = await verifyAtlas(atlas,name), n = atlas.labels.length;
  const pair = {}, positive = {};
  for (const key of modalities) {
    pair[key] = walkGraph(n,atlas[key]);
    positive[key] = pair[key].positive;
  }
  const {doi, attribution, license} = evidence;
  const circuit = Object.freeze({name,pin,n,labels:Object.freeze(atlas.labels),
    positive:Object.freeze(positive),doi,attribution,license});
  circuits.set(circuit,pair);
  return circuit;
}

function condition(values,source) {
  const result = Float64Array.from(values);
  result[source] = 0;
  const outside = result.reduce((s,v)=>s+v,0);
  requireValue(Number.isFinite(outside) && outside > 0, 'No off-source mass');
  for (let i=0; i<result.length; i++) result[i] /= outside;
  return result;
}

function distance(a,b) {
  let total = 0;
  for (let i=0; i<a.length; i++) total += Math.abs(a[i] - b[i]);
  return total / 2;
}

export function trace(circuit,source,t) {
  const graph = circuits.get(circuit);
  requireValue(graph && times.includes(t), 'Unknown circuit or time');
  const alpha = walk(graph.alpha,source,t), fmri = walk(graph.fmri,source,t);
  return {source,t,alpha,fmri,alphaSelf:alpha[source],fmriSelf:fmri[source],
    tv:t === 0 ? null : distance(condition(alpha,source),condition(fmri,source))};
}

function reference(a,b,n,seed) {
  const next = sampler(seed,n/2), draws = 999, distances = [];
  for (let r=0; r<draws; r++) {
    const order = next();
    let total = 0;
    for (let i=0; i<n; i++) {
      const x = a[order[i]], y = b[i];
      let d = 0;
      for (let j=0; j<n; j++) d += Math.abs(x[order[j]] - y[j]);
      total += d/2;
    }
    distances.push(total/n);
  }
  const sorted = distances.slice().sort((x,y)=>x-y);
  const quantile = p => {
    const index = p*(draws-1), k = Math.floor(index);
    return sorted[k] + (index-k)*(sorted[k+1]-sorted[k]);
  };
  return {draws,lower:quantile(.025),median:quantile(.5),upper:quantile(.975),distances};
}

// Full precision arrays for independent verification. Keep the compact
// published record separate so interactive use never allocates this report.
export async function benchmark(name) {
  const circuit = await loadCircuit(name);
  const {n,positive,pin} = circuit, pair = circuits.get(circuit), seed = seeds[name];
  requireValue(n === 2*inputs[name].pairs, 'Incorrect atlas size');
  const byTime = times.map(t=>({t,alphaSelf:0,fmriSelf:0,meanTV:t ? 0 : null,alpha:[],fmri:[]}));
  const eeg = [], bold = [];
  for (let i=0; i<n; i++) {
    const alpha = propagate(pair.alpha,i,times), fmri = propagate(pair.fmri,i,times);
    for (let h=0; h<byTime.length; h++) {
      const record = byTime[h];
      record.alpha.push(...alpha[h]);
      record.fmri.push(...fmri[h]);
      record.alphaSelf += alpha[h][i];
      record.fmriSelf += fmri[h][i];
      if (record.t > 0) {
        const x = condition(alpha[h],i), y = condition(fmri[h],i);
        record.meanTV += distance(x,y);
        if (record.t === 1) { eeg.push(x); bold.push(y); }
      }
    }
  }
  for (const record of byTime) {
    record.alphaSelf /= n;
    record.fmriSelf /= n;
    if (record.meanTV !== null) record.meanTV /= n;
  }
  return {pin,seed,n,positive,times:byTime,reference:reference(eeg,bold,n,seed)};
}
