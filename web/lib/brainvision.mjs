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
