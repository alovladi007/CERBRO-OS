import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOLLOWUP_HEADER, FOLLOWUP_DRAWS, MAX_FOLLOWUP_BYTES, FollowupError, followupDesign, reviewPairedFollowup as review
} from '../web/lib/paired-followup.mjs';

const design = {horizon: 180, imaging: [0,20], cognition: [0,20]};
function near(got, expected, tolerance = 1e-10) {
  assert.ok(Number.isFinite(got) && Math.abs(got-expected) <= tolerance, got + ' differs from ' + expected);
}

// Balanced orthogonal development predictors, identical evaluation people.
function fixture(change = row => row, train = 40, testCount = 35) {
  const lines = [FOLLOWUP_HEADER];
  for (const split of ['development','evaluation']) {
    for (let i = 0; i < (split === 'development' ? train : testCount); i++) {
      const x = i%2 === 0 ? -1 : 1, z = i%4 < 2 ? -1 : 1;
      const history = split === 'development' ?
        [[5+2*x,8+z], [5+2*x+1+.5*x+.75*z,9+z], [0,0]] : [[5,8],[7,9],[9,10]];
      for (let visit = 0; visit < 3; visit++) {
        const row = ['SECRET_' + split[0] + '_' + i, split, visit, 90*visit, ...history[visit]];
        const next = change(row, i, visit, split === 'evaluation');
        if (next !== null) lines.push(next.join(','));
      }
    }
  }
  return lines.join('\n');
}

test('balanced design has independently calculable standardized ridge fits and controls', () => {
  const progress = [];
  const report = review(fixture(), design, (n,total) => progress.push([n,total]));
  assert.deepEqual(progress.at(-1), [FOLLOWUP_DRAWS*2, FOLLOWUP_DRAWS*2]);
  assert.ok(progress.every(([v],i) => i === 0 || progress[i-1][0] < v));
  assert.equal(report.bothObserved, 35);
  const data = report.outcomes.imaging;
  assert.equal(data.status,'scored');
  assert.equal(data.bounds,'complete');
  // At evaluation, both predictors are +1 SD. Shrinkage is 40 / (40 + 10).
  // Full forecast = 7 + 1 + .8*(.5+.75) = 9. Single forecast = 8.4.
  const expected = {persistence:2, personalSlope:0, groupSlope:1, sameMeasure:.6, bothMeasures:0};
  for (const [name, value] of Object.entries(expected)) {
    const model = data.rules[name];
    near(model.mae,value);
    near(model.signedError,-value);
    assert.deepEqual(model.fullGroupBounds, [model.mae,model.mae]);
    assert.equal(model.ci95.length,2);
  }
  const effect = data.contrasts[0];
  assert.equal(effect.left,'bothMeasures');
  assert.equal(effect.right,'sameMeasure');
  near(effect.delta,-.6);
  for (const c of data.contrasts) {
    near(c.delta, data.rules[c.left].mae-data.rules[c.right].mae);
    assert.deepEqual(c.fullGroupBounds,[c.delta,c.delta]);
  }
  // Identical evaluation people still yield uncertainty for learned slopes via development refits.
  assert.ok(data.rules.groupSlope.ci95[0] < .95 && data.rules.groupSlope.ci95[1] > 1.05);
  assert.deepEqual(data.rules.persistence.ci95,[2,2]);
  assert.deepEqual(data.contrasts[3].ci95,[-2,-2]);
  assert.doesNotMatch(JSON.stringify(report), /SECRET_|\.csv|coefficient|fileName|inputHash|predicted|anchor/);
});

test('correlated predictors agree with augmented least squares including an unpenalized intercept', () => {
  const train = [], evaluation = [];
  const text = fixture((row,i,v,e) => {
    const x = 4 + (i%13)/3, z = 1.6*x + (i%3)/2;
    const elapsed = 72 + i%31;
    const current = x + .01*elapsed*(z-8) - .25*(i%3);
    const paired = z - (i%4)/3;
    const values = [[x,z],[current, paired],[x+1,z+1]];
    if (v === 0) (e ? evaluation : train).push({values,elapsed});
    row[3] = [0, elapsed, 170][v];
    row[4] = values[v][0];
    row[5] = values[v][1];
    return row;
  });
  const actual = review(text,design);
  const sum = a => a.reduce((s,v) => s+v,0);
  const mean = a => sum(a)/a.length;
  const dot = (a,b) => sum(a.map((v,i) => v*b[i]));
  // Modified Gram-Schmidt, independent of the production centered normal equations.
  for (const [key,k] of [['imaging',0],['cognition',1]]) {
    for (const both of [false,true]) {
      const features = both ? [k,1-k] : [k];
      const centers = features.map(j => mean(train.map(t => t.values[0][j])));
      const scales = features.map((j,i) => Math.sqrt(mean(train.map(t => (t.values[0][j]-centers[i])**2))));
      const designRow = raw => [1,...features.map((j,i) => (raw[j]-centers[i])/scales[i])];
      const a = train.map(t => designRow(t.values[0]));
      const b = train.map(t => (t.values[1][k]-t.values[0][k])/t.elapsed);
      for (const idx of features.keys()) {
        a.push([0,...features.map((_,i) => i === idx ? Math.sqrt(10) : 0)]);
        b.push(0);
      }
      const q = [], r = [];
      for (const j of a[0].keys()) {
        let column = a.map(row => row[j]);
        for (let i=0; i<j; i++) {
          r[i][j] = dot(column,q[i]);
          column = column.map((v,n) => v-r[i][j]*q[i][n]);
        }
        r[j] = [];
        r[j][j] = Math.sqrt(dot(column,column));
        q[j] = column.map(v => v/r[j][j]);
      }
      const beta = q.map(col => dot(col,b));
      for (let i=beta.length-1; i>=0; i--) {
        for (let j=i+1; j<beta.length; j++) beta[i] -= r[i][j]*beta[j];
        beta[i] /= r[i][i];
      }
      const errors = evaluation.map(({values,elapsed}) => {
        const raw = values[1][k] + (180-elapsed)*dot(designRow(values[1]),beta);
        return Math.max(0, Math.min(20, raw))-values[2][k];
      });
      const model = actual.outcomes[key].rules[both ? 'bothMeasures' : 'sameMeasure'];
      near(model.signedError,mean(errors));
      near(model.mae,mean(errors.map(Math.abs)));
    }
  }
});

test('attainable worst-case contrast endpoints include observed plus every missing prediction', () => {
  const missing = value => fixture((row,i,visit,evaluation) => {
    if (evaluation && visit === 2 && i < 10) {
      if (i < 4 && value === '') return null;
      row[4] = value;
    }
    return row;
  });
  const report = review(missing(''),design);
  const data = report.outcomes.imaging;
  assert.equal(data.bounds,'forecast-distances');
  assert.deepEqual([data.issued, data.observed, data.absentVisit, data.blankMeasurement],[35,25,4,6]);
  assert.equal(report.outcomes.cognition.observed,31);
  assert.equal(report.bothObserved,25);
  near(data.contrasts[0].fullGroupBounds[0],(-.6*25-.6*10)/35);
  near(data.contrasts[0].fullGroupBounds[1],(-.6*25+.6*10)/35);
  // Each missing person in this fixture has identical forecasts. Endpoints suffice here.
  const ends = [0,20].map(y => review(missing(y),design).outcomes.imaging);
  data.contrasts.forEach((c,j) => {
    const realized = ends.map(out => out.contrasts[j].delta);
    near(c.fullGroupBounds[0],Math.min(...realized));
    near(c.fullGroupBounds[1],Math.max(...realized));
  });
  near(data.rules.bothMeasures.fullGroupBounds[0],0);
  near(data.rules.bothMeasures.fullGroupBounds[1],11*10/35);
});

test('a small missing cell uses only the declared range and never a personal distance', () => {
  const make = x => fixture((row,i,visit,evaluation) => {
    if (evaluation && i === 0) {
      if (visit === 2) return null;
      row[4] = x;
    }
    return row;
  });
  const report = review(make(2),design);
  assert.deepEqual(report,review(make(19),design));
  const {bounds, contrasts, rules} = report.outcomes.imaging;
  assert.equal(bounds,'conservative-range');
  near(contrasts[0].fullGroupBounds[0],(-.6*34-20)/35);
  near(contrasts[0].fullGroupBounds[1],(-.6*34+20)/35);
  near(rules.bothMeasures.fullGroupBounds[1],20/35);
});

test('dates and outcomes from the final visit cannot affect eligibility or earlier model fits', () => {
  const altered = fixture((row,i,visit,evaluation) => {
    if (visit === 2) {
      row[3] = i%2 === 0 ? 150 : 209;
      if (!evaluation) row[4] = row[5] = 20;
      else row[5] = '';
    }
    return row;
  });
  const baseline = review(fixture(),design), updated = review(altered,design);
  assert.deepEqual(baseline.outcomes.imaging,updated.outcomes.imaging);
  assert.deepEqual(baseline.evaluation,updated.evaluation);
  assert.equal(updated.outcomes.cognition.issued,35);
  assert.equal(updated.outcomes.cognition.status,'insufficient-observations');
  assert.equal(updated.outcomes.cognition.rules,undefined);
  const developmentAbsent = fixture((r,i,v,e) => !e && v === 2 ? null : r);
  assert.deepEqual(review(developmentAbsent,design).outcomes,baseline.outcomes);
  const [header,...rows] = fixture().split('\n');
  const grouped = [];
  for (let k=0; k<rows.length; k+=3) grouped.unshift(rows.slice(k,k+3));
  assert.deepEqual(review('\uFEFF'+[header,...grouped.flat()].join('\r\n')+'\r\n',design),baseline);
});

test('constant predictors, personal clipping, interval differences and zero outcomes are valid', () => {
  const text = fixture((row,i,v,e) => {
    row[3] = (e ? [10,60,180] : [0,100,180])[v];
    row[4] = row[5] = (e ? [2,8,0] : [3,6,0])[v];
    return row;
  });
  const report = review(text, {horizon:180, imaging:[0,10], cognition:[0,16]});
  const {imaging,cognition} = report.outcomes;
  near(imaging.rules.persistence.mae,8);
  near(imaging.rules.personalSlope.mae,10);
  near(cognition.rules.personalSlope.mae,16);
  for (const key of ['bothMeasures','sameMeasure','groupSlope']) {
    near(imaging.rules[key].mae,10);
    near(cognition.rules[key].mae,8+120*3/100);
  }
  assert.deepEqual(cognition.contrasts[0].ci95,[0,0]);
  assert.equal(imaging.observed,35);
});

test('uncertainty preserves within-participant pairing across all methods', () => {
  const report = review(fixture((row,i,v,e) => {
    if (e && v === 2) row[4] = 9 + i%8;
    return row;
  }),design);
  const {rules, contrasts} = report.outcomes.imaging;
  assert.ok(rules.persistence.ci95[0] < rules.persistence.ci95[1]);
  assert.ok(rules.personalSlope.ci95[0] < rules.personalSlope.ci95[1]);
  assert.deepEqual(contrasts[3].ci95,[-2,-2]);
});

test('apply sequential history exclusions and score endpoints independently', () => {
  const change = (row,i,v,e) => {
    if (e && i === 0 && v !== 2) return null;
    if (e && i === 1 && v === 1) row[4] = '';
    if (e && i >= 26 && v === 2) row[5] = '';
    return row;
  };
  const first = review(fixture(change,39),design);
  assert.deepEqual(first.evaluation, {assigned:35, noBaseline:1, noInterim:1, eligible:33});
  assert.equal(first.outcomes.imaging.status,'insufficient-development');
  assert.equal(first.outcomes.imaging.issued,0);
  const second = review(fixture(change),design);
  assert.equal(second.outcomes.imaging.status,'scored');
  assert.equal(second.outcomes.cognition.observed,24);
  assert.equal(second.outcomes.cognition.status,'insufficient-observations');
  assert.equal(second.outcomes.cognition.rules,undefined);
  assert.equal(second.outcomes.cognition.contrasts,undefined);
});

test('reject unreviewed ranges, oversized or malformed rows, conflicting codes and partition leakage', () => {
  for (const bad of [undefined, {...design,horizon:30.5}, {...design,horizon:3651}, {...design,imaging:null},
    {...design,imaging:[2,2]}, {...design,cognition:[0,1e-9]}, {...design,cognition:[0,Infinity]},
    {...design,imaging:[0,null]}, {...design,imaging:[0,'7']}]) assert.throws(() => followupDesign(bad), FollowupError);
  const text = fixture();
  const invalid = [text.replace(FOLLOWUP_HEADER,'person,partition,visit,day,value'),text+'\n\n',text+'\n'+text.split('\n')[1],
    text.replace('SECRET_d_0,development,0','SECRET_d_0,evaluation,0'),
    text.replace('SECRET_d_0,development,0','secret_D_0,development,0'),
    text.replace(',1,90,',',1,120,'), text.replace(',2,180,',',2,210,'), text.replace(',2,180,',',2,149.999,'),
    text.replace(',0,0,',',0,-1,'), text.replace(',2,180,0,0',',2,180,0,-2'),
    text.replace(',2,180,0,0',',2,180,0,1e-999'), text.replace(',2,180,0,0',',2,180,0,NaN'),
    text.replace(',2,180,0,0',',2,180,0,=2+2'), text.replace('SECRET_d_0','"SECRET"'),
    text+'\n'+'a'.repeat(257), 'a'.repeat(MAX_FOLLOWUP_BYTES+1), fixture(r=>r,4),
    [FOLLOWUP_HEADER,...Array.from({length:2501},(_,i) => 'i'+i+',development,0,0,1,1')].join('\n')];
  for (const bad of invalid) {
    assert.throws(() => review(bad,design), error => error instanceof FollowupError && !error.message.includes('SECRET'));
  }
});

test('worker decodes UTF-8 strictly and responds with only progress, summary or a fixed error', async () => {
  const prior = globalThis.self, replies = [];
  globalThis.self = {postMessage: value => replies.push(value)};
  try {
    await import('../web/lib/paired-followup-worker.mjs');
    const submit = value => self.onmessage({data:{file:new File([value],'SECRET.csv'),options:design}});
    await submit(new Uint8Array([0xc3,0x28]));
    assert.match(replies.pop().error,/UTF-8/);
    await submit(fixture());
    assert.equal(replies.at(-1).result.outcomes.imaging.status,'scored');
    assert.ok(replies.slice(0,-1).every(row => Object.keys(row).join() === 'done,total'));
    assert.doesNotMatch(JSON.stringify(replies),/SECRET/);
  } finally {
    if (prior === undefined) delete globalThis.self;
    else globalThis.self = prior;
  }
});
