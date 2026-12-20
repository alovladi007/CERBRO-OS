// Two classifiers must have scored the SAME cases. Compare correctness within
// each reference class. A confusion matrix alone cannot identify joint errors.
const sum = xs => xs.reduce((a,b) => a+b,0);

function read(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2 || matrix.length > 32)
    throw Error('Expected a square confusion matrix');
  const sizes = Array.from(matrix, row => {
    if (!Array.isArray(row) || row.length !== matrix.length ||
        !Array.from(row).every(n => Number.isSafeInteger(n) && n >= 0))
      throw Error('Expected nonnegative integer counts in each row');
    return sum(row);
  });
  if (sizes.some(n => !n) || !Number.isSafeInteger(2*sum(sizes)))
    throw Error('Missing class or unsafe count');
  return sizes;
}

export function pairedErrors(baseline, alternative) {
  const sizes = read(baseline), other = read(alternative);
  if (sizes.length !== other.length || sizes.some((n,i) => n !== other[i]))
    throw Error('Reference row totals differ');
  const rows = sizes.map((n,i) => {
    const a = baseline[i][i], b = alternative[i][i];
    // Intersection of sets of sizes a and b in a universe of n.
    const low = Math.max(0,a+b-n), high = Math.min(a,b);
    return {support:n, baseline:a, alternative:b, net:b-a, recallChange:(b-a)/n,
      bothCorrect:[low,high], corrected:[b-high,b-low], lost:[a-high,a-low],
      bothWrong:[n-a-b+low,n-a-b+high]};
  });
  const total = key => sum(rows.map(r => r[key]));
  const bounds = key => [0,1].map(i => sum(rows.map(r => r[key][i])));
  const n = total('support'), net = total('net');
  return {rows, n, net, pooledAccuracyChange:net/n,
    pooledBalancedChange:total('recallChange')/rows.length,
    corrected:bounds('corrected'), lost:bounds('lost'),
    bothCorrect:bounds('bothCorrect'), bothWrong:bounds('bothWrong')};
}

// Hold each conditional prediction distribution fixed and vary class shares.
// Report undefined precision as null when no probability mass is predicted.
export function reweight(matrix, shares) {
  const sizes = read(matrix);
  if (!Array.isArray(shares) || shares.length !== sizes.length ||
      !Array.from(shares).every(w => Number.isFinite(w) && w >= 0 && w <= 1) ||
      Math.abs(sum(shares)-1) > 1e-12) throw Error('Invalid reference proportions');
  const joint = matrix.map((row,i) => row.map(n => n/sizes[i]*shares[i]));
  const predicted = sizes.map((_,i) => sum(joint.map(row => row[i])));
  const hits = joint.map((row,i) => row[i]);
  const precision = hits.map((v,i) => predicted[i] ? v/predicted[i] : null);
  const f1 = hits.map((v,i) => shares[i]+predicted[i] ? 2*v/(shares[i]+predicted[i]) : null);
  return {shares:[...shares], joint, predicted, precision, f1, accuracy:sum(hits),
    macroF1:f1.includes(null) ? null : sum(f1)/f1.length};
}

export function cueSensitivity(before, after, right) {
  const comparison = pairedErrors(before, after);
  if (comparison.rows.length !== 2) throw Error('Two instructed sides required');
  const [leftDelta,rightDelta] = comparison.rows.map(r => r.recallChange);
  const crossing = leftDelta === rightDelta ? null : leftDelta/(leftDelta-rightDelta);
  const weights = [1-right,right];
  const baseline = reweight(before,weights), alternative = reweight(after,weights);
  return {comparison, baseline, alternative, delta:alternative.accuracy-baseline.accuracy,
    equalAtRight:crossing !== null && crossing > 0 && crossing < 1 ? crossing : null,
    alwaysEqual:leftDelta === 0 && rightDelta === 0};
}
