// Preserve the original paired ledger and load key handling only on demand.
export async function resolve([step]=[]) {
  if (step==='assignments') return {render:(await import('./signed-review.mjs')).renderSignedReview};
  return {render:(await import('./research-tools.mjs')).review};
}
