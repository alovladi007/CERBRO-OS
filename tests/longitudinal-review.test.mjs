import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewLongitudinal, visitWindows, MAX_LONGITUDINAL_BYTES} from '../web/lib/longitudinal-review.mjs';
import {LONGITUDINAL_EVIDENCE as evidence} from '../web/lib/longitudinal-review-evidence.mjs';

const header = 'person,partition,visit,day,value';
const near = (got, expected) => assert.ok(Math.abs(got-expected) < 1e-9, got + ' versus ' + expected);
function make(n = 10, transform = ({row}) => row, paired = false) {
  const result = [paired ? 'person,partition,visit,day,imaging,cognition' : header];
  for (let visit = 0; visit < 3; visit++) {
    for (const split of ['development','evaluation']) {
      for (let p = 0; p < n; p++) {
        const code = 'private_' + split[0] + '_' + p;
        const value = visit === 0 ? 0 : visit === 1 ? (split === 'development' ? 3 : 2) : 4;
        const row = [code,split,visit,visit*90,value];
        if (paired) row.push(value+10);
        const output = transform({row, split, p, visit});
        if (output) result.push(output.join(','));
      }
    }
  }
  return result.join('\n');
}

test('a person contributes once and every forecast uses a fixed horizon', () => {
  const text = make();
  const report = reviewLongitudinal(text);
  const {evaluation,forecast:f} = report.outcomes.value;
  assert.equal(report.rows, 60);
  assert.equal(report.evaluationPeople, 10);
  assert.equal(evaluation.change.n, 10);
  assert.equal(evaluation.change.mean, 4);
  near(evaluation.changePer30Days.mean, 2/3);
  assert.equal(evaluation.change.interval95, null);
  near(f.persistenceMae, 2);
  near(f.personalMae, 0);
  near(f.pooledMae, 1);
  near(f.personalMinusPersistence.mean, -2);
  near(f.pooledMinusPersistence.mean, -1);
  assert.doesNotMatch(JSON.stringify(report), /private_|pseudonym|\.csv/);
  assert.deepEqual(report,reviewLongitudinal('\uFEFF' + text.replaceAll('\n','\r\n')+'\r\n'));
});

test('development targets and future attendance dates cannot enter a forecast', () => {
  const original = reviewLongitudinal(make()).outcomes.value;
  const altered = reviewLongitudinal(make(10, ({row,split,visit}) => {
    if (visit === 2) {
      if (split === 'development') row[4] = 9e6;
      row[3] = 208;
    }
    return row;
  })).outcomes.value;
  assert.deepEqual(original.forecast, altered.forecast);
  assert.notEqual(original.evaluation.pairedDays, altered.evaluation.pairedDays);
  assert.notEqual(original.development.change.mean, altered.development.change.mean);
});

test('paired uncertainty uses participant variation, without treating visits as independent', () => {
  const {evaluation} = reviewLongitudinal(make(10, ({row,visit,p}) => {
    if (visit === 2) row[4] = p;
    return row;
  })).outcomes.value;
  near(evaluation.change.mean, 4.5);
  const margin = 2.2621571628540993 * Math.sqrt(82.5/90);
  near(evaluation.change.interval95[0], 4.5-margin);
  near(evaluation.change.interval95[1], 4.5+margin);
});

test('distinguish missed visits, absent values, missing baseline and return after an interim gap', () => {
  const {evaluation:e,forecast:f} = reviewLongitudinal(make(12, ({row,p,visit}) => {
    if (p === 0 && visit === 0) return null;
    if (p === 1 && visit === 1) row[4] = '';
    if (p === 2 && visit === 2) row[4] = '';
    if (p === 3 && visit === 2) return null;
    return row;
  })).outcomes.value;
  assert.deepEqual(e.windows[2], {measured:10, blank:1, absent:1});
  assert.equal(e.noBaseline, 1);
  assert.equal(e.baseline, 11);
  assert.equal(e.blankFinal, 1);
  assert.equal(e.absentFinal, 1);
  assert.equal(e.returnedAfterGap, 1);
  assert.equal(e.change.n, 9);
  assert.equal(e.change.interval95, null);
  assert.equal(e.baselineByRetention, null);
  assert.equal(f.eligible, 10);
  assert.equal(f.missingFinal, 2);
  assert.equal(f.evaluated, 8);
});

test('descriptive retention comparison requires two sufficiently large groups', () => {
  const {evaluation:e} = reviewLongitudinal(make(10, ({row,visit,p}) => {
    if (visit === 0) row[4] = p;
    if (visit === 2 && p >= 5) return null;
    return row;
  })).outcomes.value;
  assert.deepEqual(e.baselineByRetention, {paired:2,lost:7});
});

test('overlap is within a visit and both outcomes have independent denominators', () => {
  const report = reviewLongitudinal(make(8, ({row,visit,p}) => {
    if (visit === 2 && p < 2) row[4] = '';
    if (visit === 0 && p === 3) row[5] = '';
    return row;
  }, true));
  assert.equal(report.outcomes.imaging.evaluation.change.n, 6);
  assert.equal(report.outcomes.cognition.evaluation.change.n, 7);
  assert.deepEqual(report.aligned.evaluation, {sameVisit:[7,8,6],bothEndpoints:5});
  assert.equal(report.aligned.development.bothEndpoints, 5);
});

test('small and empty cells never emit outcome means or intervals', () => {
  const {evaluation:e, forecast:f} = reviewLongitudinal(make(5, ({row, split, visit, p}) => {
    if (split === 'evaluation' && visit === 2 && p === 0) return null;
    if (split === 'development' && visit === 1) row[4] = '';
    return row;
  })).outcomes.value;
  assert.deepEqual(e.change, {n:4, mean:null, interval95:null});
  assert.equal(e.pairedDays, null);
  assert.equal(f.personalMae, null);
  assert.equal(f.pooledMae, null);
  assert.equal(f.meanDailyTrainingSlope, null);
  assert.equal(f.pooledMinusPersistence, null);
});

test('blocks duplicate visits, partition leakage, out-of-order times and unwanted columns', () => {
  const t = make(5), first = t.split('\n')[1];
  for (const bad of [
    make(4), t + '\n' + first, t.replace('private_e_0,evaluation','private_d_0,evaluation'),
    t.replace('private_e_0','Private_E_0'), t.replace(',0,0,0',',0,30,0'),
    t.replace(',1,90,',',1,120,'), t.replace(',2,180,',',2,210,'),
    t.replace(',2,180,',',2,149.99,'), t.replace(',0,0,',',0,-1,'),
    t.replace(',0,0,0',',1,90,0'), t.replace(',1,90,',',1,Infinity,'),
    t.replace(',2,180,4',',2,180,NaN'), t.replace(',2,180,4',',2,180,0x42'),
    t.replace(',2,180,4',',2,180,1e51'), t.replace('value','value,note'),
    t.replace('private_d_0','<script>'), t.replace('private_d_0','"private_d_0"'),
    t.replace('private_d_0','X'.repeat(500)), '\n'.repeat(60004), 'a'.repeat(MAX_LONGITUDINAL_BYTES+1),
  ]) assert.throws(() => reviewLongitudinal(bad));
  for (const horizon of [0,29,3651,90.5,Infinity,'180']) assert.throws(() => visitWindows(horizon));
  assert.deepEqual(visitWindows(90),[[0,15],[30,60],[75,105]]);
  assert.throws(() => reviewLongitudinal(t,90));
});

test('UCI release has coherent counts and estimands from distinct people', () => {
  const {coverage:c, report:r, source} = evidence;
  assert.equal(source.license,'CC BY 4.0');
  assert.equal(c.sourceRows,5875);
  assert.equal(c.negativeTimeRows+c.retainedRows+c.outsideWindowRows,c.sourceRows);
  assert.equal(c.retainedRows,3827);
  assert.equal(c.personDays,646);
  assert.equal(r.developmentPeople+r.evaluationPeople,42);
  assert.equal(r.rows,c.visits);
  assert.equal(r.rows,126);
  const {forecast:f,evaluation:e} = r.outcomes.value;
  assert.equal(f.evaluated,21);
  near(e.change.mean,0.7849642857142853);
  near(f.personalMae-f.persistenceMae,f.personalMinusPersistence.mean);
  near(f.pooledMae-f.persistenceMae,f.pooledMinusPersistence.mean);
  assert.ok(f.personalMinusPersistence.interval95[0] < 0 && f.personalMinusPersistence.interval95[1] > 0);
  assert.ok(f.pooledMinusPersistence.interval95[0] < 0 && f.pooledMinusPersistence.interval95[1] > 0);
  assert.doesNotMatch(JSON.stringify(evidence), /"subject#"|"test_time"|"person"|"age"|"sex"/);
});
