import { orderAudit } from './brainvision-order.mjs';
import { audit } from './brainvision-audit.mjs';
import { selection } from './brainvision-selection.mjs';
import { inventory } from './brainvision-inventory.mjs';
export { inventory };

export function buildPlan({ tasks, commit } = {}) {
  if (commit !== inventory.commit || !Array.isArray(tasks) || tasks.length !== 2) return null;
  const row = inventory.contrasts.find(c => c.tasks.every((name, i) => name === tasks[i]));
  if (!row) return null;
  return {
    schema: 'cerbro-brainvision-plan-v1', accession: inventory.accession, version: inventory.version,
    commit, tasks: [...row.tasks], candidatePeople: row.candidatePeople,
    channels: ['O1', 'Oz', 'O2', 'Pz'], method: 'posterior-log-power-ridge-v1',
    split: 'keyed-dataset-wide-subject-group-60-20-20-v2',
    train: 'session1', validation: 'session2', primary: 'session3',
    status: 'review-required',
  };
}

export function visitScreen(row, source=selection) {
  const pinned=inventory.contrasts.find(r=>r.tasks.every((name,i)=>row.tasks[i]===name));
  const item=source.contrasts.find(r=>r.tasks.join('|')===row.tasks.join('|'));
  if(!pinned || source.commit!==inventory.commit || source.schema!=='cerbro-visit-screen-v1' ||
      item?.visits?.length!==3 || pinned.candidatePeople!==row.candidatePeople)
    throw Error('Unknown visit inventory');
  let previous=inventory.people;
  const result=item.visits.map(({both,retained},i)=>{
    if(!Number.isInteger(both) || !Number.isInteger(retained) || both<0 || both>inventory.people ||
        retained<Math.max(0,previous+both-inventory.people) || retained>Math.min(both,previous))
      throw Error('Inconsistent visit counts');
    const lost=previous-retained;
    previous=retained;
    return [i+1,both,retained,lost];
  });
  if(previous!==pinned.candidatePeople)throw Error('Unexpected final cohort');
  return result;
}

// Keep evidence separate from the frozen protocol. This check cannot grant clearance.
export function discrepancyReview(row, source = audit) {
  const pair = inventory.contrasts.find(r => r.tasks.join('|') === row.tasks.join('|'));
  if (!pair || source.schema !== 'cerbro-brainvision-audit-v1' || source.commit !== inventory.commit ||
      source.accession !== inventory.accession || source.version !== inventory.version ||
      source.scope !== 'metadata-only' || source.decision !== 'hold' || source.channelOrders !== 1 ||
      source.expectedSignalBytes !== 300 * inventory.hz * inventory.channelRows * 4 ||
      source.contrasts.length !== inventory.contrasts.length) throw Error('Unexpected audit release');
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const verify = (summary, expected) => {
    const { records, typeOnlyDisagreement, totalDisagreement, sizeMismatch, bothFlags, people } = summary;
    const { channelOnly, sizeOnly, both, noFlags } = people;
    const channels = typeOnlyDisagreement + totalDisagreement;
    if (![records, typeOnlyDisagreement, totalDisagreement, sizeMismatch, bothFlags,
          channelOnly, sizeOnly, both, noFlags].every(count) ||
        records !== expected.recordings || channels !== expected.countMismatch ||
        sizeMismatch !== expected.irregularBytes || bothFlags > Math.min(channels, sizeMismatch) ||
        channelOnly + sizeOnly + both + noFlags !== inventory.people ||
        channelOnly + both > channels || sizeOnly + both > sizeMismatch ||
        (bothFlags > 0 && !both) || (expected.candidatePeople != null && noFlags !== expected.candidatePeople))
      throw Error('Inconsistent audit counts');
  };
  verify(source.totals, inventory);
  if (source.totals.typeOnlyDisagreement !== inventory.declaredChannels[60] ||
      source.totals.totalDisagreement !== inventory.declaredChannels[64]) throw Error('Unexpected channel split');
  const selected = source.contrasts[inventory.contrasts.indexOf(pair)];
  if (selected.tasks.join('|') !== pair.tasks.join('|')) throw Error('Unexpected comparison');
  verify(selected, pair);
  const sizes = source.sizeExceptions.filter(e => pair.tasks.includes(e.task));
  if (sizes.some(e => !inventory.sessions.includes(e.session) || !count(e.bytes) || !e.bytes ||
      e.bytes === source.expectedSignalBytes || !count(e.records) || !e.records) ||
      sizes.reduce((n, e) => n + e.records, 0) !== selected.sizeMismatch)
    throw Error('Inconsistent annex size evidence');
  return { schema: source.schema, accession: source.accession, version: source.version, commit: source.commit,
    descriptionSha256: source.descriptionSha256, scope: source.scope, decision: source.decision,
    expectedSignalBytes: source.expectedSignalBytes, channelOrders: source.channelOrders, comparison: selected, sizes };
}

// A participant-level design check. Do not add this evidence to the study plan or sync record.
export function orderReview(row, source = orderAudit) {
  const index = inventory.contrasts.findIndex(p => p.tasks.join('|') === row.tasks.join('|'));
  const pair = inventory.contrasts[index], item = source.contrasts[index];
  const require = ok => { if (!ok) throw Error('Inconsistent recording order evidence'); };
  const count = n => Number.isSafeInteger(n) && n >= 0;
  const sum = values => values.reduce((a,b) => a+b, 0);
  const n = inventory.people, sessions = inventory.sessions.length, ranks = inventory.tasks.length;
  require(pair && source.schema === 'cerbro-brainvision-order-v1' && source.decision === 'hold' &&
    source.accession === inventory.accession && source.version === inventory.version &&
    source.commit === inventory.commit && source.scope === 'metadata-only' &&
    source.people === n && source.sessions === sessions && source.contrasts.length === inventory.contrasts.length &&
    source.comparisonRelease.version === '1.0.1' &&
    source.comparisonRelease.commit === 'f3ce98fa8e907b2498ebd359a1ea12f911a0964c' &&
    source.comparisonRelease.changedFiles.join('|') === 'CHANGES|dataset_description.json' &&
    ['participants.tsv','participants.json'].every(k => /^[a-f0-9]{64}$/.test(source.sourceSha256[k])));
  require(item.tasks.join('|') === pair.tasks.join('|') && item.people === pair.candidatePeople &&
    row.candidatePeople === item.people && item.positions.length === 2);
  const positions = source.fullPositions;
  for (const task of inventory.tasks) {
    const rows = positions[task];
    require(rows.length === sessions && rows.every(r => r.length === ranks && r.every(count) && sum(r) === n));
  }
  // Every participant contributes exactly one task to each session × position.
  for (let s = 0; s < sessions; s++) {
    for (let k = 0; k < ranks; k++) require(sum(inventory.tasks.map(t => positions[t][s][k])) === n);
  }
  const subset = item.positions;
  for (const [i, task] of item.tasks.entries()) {
    require(subset[i].length === ranks && subset[i].every((v,k) => count(v) &&
      v <= sum(positions[task].map(s => s[k])) && v + subset[1-i][k] <= item.people * sessions) &&
      sum(subset[i]) === item.people * sessions);
  }
  const disjoint = subset[0].every((v,k) => !v || !subset[1][k]);
  for (const key of ['session1','session3']) {
    const { correct, ties, trials } = item.controls[key];
    require([correct, ties, trials].every(count) && trials === item.people * 2 &&
      correct + ties <= trials && (!disjoint || correct + ties === trials));
  }
  require(Boolean(item.selection) === (index === 0));
  if (item.selection) {
    for (const [side, size] of [['retained', item.people], ['excluded', n-item.people]]) {
      const { people, female, meanAgeYears } = item.selection[side];
      require(people === size && count(female) && Math.min(female, people-female) >= 5 &&
        Number.isFinite(meanAgeYears) && meanAgeYears >= 18 && meanAgeYears <= 100);
    }
  }
  return {
    schema: source.schema, accession: source.accession, version: source.version, commit: source.commit,
    sourceSha256: source.sourceSha256, comparisonRelease: source.comparisonRelease,
    scope: source.scope, decision: source.decision, people: n, sessions, fullPositions: positions,
    comparison: item, disjointPositions: disjoint,
    method: 'Leave one person out. Other participants vote by position in session 1 or 3. Score both session 3 labels. Ties earn half credit. No EEG used.',
  };
}

// With one recording per label, the two diagonal counts and the number of
// informative pairs determine how many people had both answers right or wrong.
export function pairedEvidence(matrix, n, primary) {
  const fail = () => { throw Error('Inconsistent paired result'); };
  if (!Number.isInteger(n) || n < 3 || n > Math.floor(inventory.people / 5) ||
      !Array.isArray(matrix) || matrix.length !== 2 || !matrix.every(row => Array.isArray(row) &&
        row.length === 2 && row.every(v => Number.isInteger(v) && v >= 0) && row[0]+row[1] === n)) fail();
  const { informativePairs: informative, accuracy, pairedTwoSidedP, bootstrap95 } = primary;
  const a = matrix[0][0], b = matrix[1][1];
  const both = (informative + a + b - n) / 2, neither = informative - both;
  if (!Number.isInteger(informative) || informative < 0 || informative > n ||
      !Number.isInteger(both) || both < 0 || neither < 0 || both > Math.min(a,b)) fail();
  // Exact two-sided binomial tail for the 0.5 label-swap null.
  const tail = Math.min(both, neither);
  let term = 1, total = 1;
  for (let j=1; j<=tail; j++) {
    term = term * (informative-j+1) / j;
    total += term;
  }
  const p = Math.min(1, 2*total/2**informative);
  const support = [neither ? 0 : null, n > informative ? 0.5 : null, both ? 1 : null].filter(x => x != null);
  if (!Array.isArray(bootstrap95) || bootstrap95.length !== 2 ||
      ![...bootstrap95,accuracy,pairedTwoSidedP].every(x => Number.isFinite(x) && x >= 0 && x <= 1) ||
      bootstrap95[0] > bootstrap95[1] || bootstrap95[0] < support[0] || bootstrap95[1] > support.at(-1) ||
      Math.abs(accuracy-(a+b)/(2*n)) > 1e-10 || Math.abs(pairedTwoSidedP-p) > 1e-10) fail();
  return { bothCorrect:both, bothWrong:neither, oneCorrect:n-informative, pairedTwoSidedP:p };
}
