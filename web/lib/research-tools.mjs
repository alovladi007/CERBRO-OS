import { metaAnalyze } from './meta.mjs';
import { decisionCurve } from './ml-eval.mjs';
import { quantile } from './stats.mjs';
import { parseCSV } from './csv.mjs';
import { rng } from './ml.mjs';

export function pairedScreen(records) {
  let paired = 0, agreements = 0, firstIncludes = 0, secondIncludes = 0;
  for (const { first, second } of records) {
    if (![first, second].every(x => ['include','exclude'].includes(x))) continue;
    paired++;
    agreements += Number(first === second);
    firstIncludes += Number(first === 'include');
    secondIncludes += Number(second === 'include');
  }
  if (!paired) return { paired, agreements, conflicts: 0, kappa: null };
  const expected = (firstIncludes * secondIncludes + (paired-firstIncludes)*(paired-secondIncludes)) / paired**2;
  return { paired, agreements, conflicts: paired-agreements,
    kappa: expected === 1 ? null : (agreements/paired-expected)/(1-expected) };
}

export function eventEffects(eventsA, totalA, eventsB, totalB) {
  if (![eventsA,totalA,eventsB,totalB].every(Number.isSafeInteger) || totalA < 1 || totalB < 1 ||
      eventsA < 0 || eventsB < 0 || eventsA > totalA || eventsB > totalB) throw Error('Enter valid event and participant counts.');
  const intervention = eventsA/totalA, control = eventsB/totalB, difference = intervention-control;
  return { intervention, control, difference, riskRatio: control ? intervention/control : null,
    numberNeeded: difference ? Math.ceil(1/Math.abs(difference)-1e-12) : null,
    direction: difference < 0 ? 'fewer adverse events' : difference > 0 ? 'more adverse events' : 'equal risks' };
}

// Pointwise paired-row percentile bootstrap, evaluated on fixed out-of-sample predictions.
export function benefitIntervals(outcome, risk, thresholds, { repetitions = 500, seed = 42 } = {}) {
  if (!Array.isArray(outcome) || !Array.isArray(risk) || outcome.length !== risk.length || outcome.length < 2 ||
      !outcome.every(x => x === 0 || x === 1) || !risk.every(p => Number.isFinite(p) && p >= 0 && p <= 1))
    throw Error('Supply one binary outcome and probability per independent participant.');
  if (!Array.isArray(thresholds) || !thresholds.length || !thresholds.every(t => Number.isFinite(t) && t > 0 && t < 1) ||
      !Number.isSafeInteger(repetitions) || repetitions < 100 || repetitions > 2000) throw Error('Invalid thresholds or bootstrap count.');
  const draw = rng(seed), point = decisionCurve(outcome,risk,{thresholds});
  // At each threshold a participant contributes +1, -odds, or zero.
  // Resample participant indices once per replicate across all thresholds.
  const samples = point.map(() => []);
  for (let b=0; b<repetitions; b++) {
    const y=[], p=[];
    for (let i=0; i<outcome.length; i++) {
      const k=Math.floor(draw()*outcome.length); y.push(outcome[k]); p.push(risk[k]);
    }
    decisionCurve(y,p,{thresholds}).forEach((row,j) => samples[j].push(row.model));
  }
  return point.map((row,j) => {
    const sorted = samples[j].sort((a,b) => a-b);
    return {...row, lower:quantile(sorted,.025), upper:quantile(sorted,.975)};
  });
}

export function mutationLandscape(text) {
  const { headers, rows } = parseCSV(text.split(/\r?\n/).filter(l=>!l.startsWith('#')).join('\n'),{delimiter:'\t'});
  const columns=['Hugo_Symbol','Tumor_Sample_Barcode','Variant_Classification'].map(h=>headers.indexOf(h));
  if(columns.includes(-1)) throw Error('MAF needs Hugo_Symbol, Tumor_Sample_Barcode and Variant_Classification.');
  const proteinColumn=headers.indexOf('Protein_position');
  const transcriptColumn=headers.indexOf('Transcript_ID');
  const proteins=new Map();
  let unmappedRows=0;
  const samples=new Set(), genes=new Map();
  for(const row of rows) {
    const [gene,sample,classification]=columns.map(i=>row[i]);
    if(!gene || !sample || !classification) throw Error('Missing gene, sample or classification.');
    samples.add(sample);
    const transcript=row[transcriptColumn]?.trim();
    const match=/^([1-9]\d*)(?:\/([1-9]\d*))?$/.exec(row[proteinColumn]?.trim() || '');
    const position=match ? Number(match[1]) : NaN;
    if (transcript && !/^(?:-|\.|NA|N\/A)$/i.test(transcript) && Number.isSafeInteger(position) &&
        (!match[2] || position<=Number(match[2]))) {
      const key=JSON.stringify([gene,transcript]);
      if(!proteins.has(key)) proteins.set(key,{gene,transcript,sites:new Map()});
      const sites=proteins.get(key).sites;
      if(!sites.has(position)) sites.set(position,new Set());
      sites.get(position).add(sample);
    } else unmappedRows++;
    if(!genes.has(gene)) genes.set(gene,new Map());
    const calls=genes.get(gene);
    if(!calls.has(sample)) calls.set(sample,new Set());
    calls.get(sample).add(classification);
  }
  const proteinGroups=[...proteins.values()].map(({gene,transcript,sites})=>({gene,transcript,sites:[...sites].sort(([a],[b])=>a-b).map(([position,ids])=>({position,sampleCount:ids.size}))})).sort((a,b)=>a.gene.localeCompare(b.gene)||a.transcript.localeCompare(b.transcript));
  return {proteinGroups,unmappedRows,samples:[...samples].sort(),genes:[...genes].map(([gene,calls])=>({
    gene,sampleCount:calls.size,calls:Object.fromEntries([...calls].map(([sample,types])=>[sample,[...types].sort()]))
  })).sort((a,b)=>b.sampleCount-a.sampleCount||a.gene.localeCompare(b.gene))};
}

export function includedAppraisals(project) {
  const papers = new Map(project.papers.map(p => [p.key,p]));
  return (project.pairedReview || []).filter(r => {
    if (!papers.has(r.key) || ![r.first,r.second].every(v => ['include','exclude'].includes(v))) return false;
    return r.first === r.second ? r.first === 'include' : r.resolution === 'include' && Boolean(r.reason?.trim());
  }).map(review => ({paper:papers.get(review.key),review,appraisal:(project.journalRecords || []).find(a => a.key === review.key)}));
}

export function poolAppraisals(entries) {
  if (entries.length < 2) throw Error('Select at least two independent studies.');
  const outcomes = new Set(entries.map(({appraisal}) => appraisal?.outcome?.trim().toLowerCase()));
  if (outcomes.size !== 1 || ![...outcomes][0]) throw Error('Select studies with the same outcome and follow-up.');
  const studies = entries.map(({paper,appraisal}) => {
    const counts = [appraisal.n0,appraisal.n1,appraisal.n2,appraisal.n3];
    if (counts.some(v => v == null || String(v).trim() === '')) throw Error('Incomplete extraction: '+paper.title);
    const [a,n,b,m] = counts.map(Number);
    const effects = eventEffects(a,n,b,m);
    const se = Math.sqrt(effects.intervention*(1-effects.intervention)/n + effects.control*(1-effects.control)/m);
    if (!se) throw Error('Zero estimated variance for '+paper.title+'. Use a sparse-event method for this selection.');
    return {name:paper.title,effect:effects.difference,se};
  });
  return {method:'Inverse-variance common-effect risk difference; independent parallel groups',outcome:entries[0].appraisal.outcome,
    studies:entries,analysis:metaAnalyze(studies)};
}
