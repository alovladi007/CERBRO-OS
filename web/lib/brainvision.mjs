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
