import { parseCSV } from './csv.mjs';

function readColumns(text, names, delimiter) {
  const clean = text.split(/\r?\n/).filter(line => line.trim() && !line.startsWith('#')).join('\n');
  // A header-only prefiltered MAF is valid when no sample had an eligible call.
  const headerOnly = !clean.includes('\n');
  const parsed = parseCSV(headerOnly ? clean+'\n'+clean : clean, {delimiter});
  const indices = names.map(name => parsed.headers.indexOf(name));
  if (indices.includes(-1)) throw Error('Required columns: '+names.join(', '));
  return headerOnly ? [] : parsed.rows.map(row => indices.map(i => row[i].trim()));
}

export function burdenFromEligibleCalls(maf, territory, policy) {
  if (typeof policy !== 'string' || !policy.trim()) throw Error('Describe the assay and upstream eligibility filters.');
  const samples = new Map();
  for (const [id, raw] of readColumns(territory,['sample','callable_mb'])) {
    const mb=Number(raw);
    if (!id || samples.has(id) || !Number.isFinite(mb) || mb<=0) throw Error('Each sample needs one positive callable territory in megabases.');
    samples.set(id,{sample:id,callableMb:mb,calls:new Set(),rows:0});
  }
  if (!samples.size) throw Error('Include at least one assayed sample.');
  const columns=['Tumor_Sample_Barcode','Chromosome','Start_Position','End_Position','Reference_Allele','Tumor_Seq_Allele2'];
  for (const [id,chr,start,end,ref,alt] of readColumns(maf,columns,'\t')) {
    const s=samples.get(id);
    if (!s) throw Error('Missing callable territory for '+id);
    const chromosome=chr.replace(/^chr/i,'').toUpperCase();
    if (!chromosome || !/^\d+$/.test(start) || !/^\d+$/.test(end) || !Number.isSafeInteger(+start) ||
        !Number.isSafeInteger(+end) || +start<1 || +end<+start || !/^(?:[ACGT]+|-)$/i.test(ref) ||
        !/^(?:[ACGT]+|-)$/i.test(alt) || ref.toUpperCase()===alt.toUpperCase())
      throw Error('Invalid normalized variant coordinates or alleles for '+id);
    s.rows++;
    s.calls.add(JSON.stringify([chromosome,+start,+end,ref.toUpperCase(),alt.toUpperCase()]));
  }
  return {method:'eligible-somatic-calls-per-callable-Mb-v1',policy:policy.trim(),samples:[...samples.values()].map(s=>{
    const mutations=s.calls.size, mutationsPerMb=mutations/s.callableMb;
    if (!Number.isFinite(mutationsPerMb)) throw Error('Rate exceeds numerical range for '+s.sample);
    return {sample:s.sample,eligibleRows:s.rows,duplicates:s.rows-mutations,mutations,callableMb:s.callableMb,mutationsPerMb};
  })};
}
