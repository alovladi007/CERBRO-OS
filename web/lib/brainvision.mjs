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
