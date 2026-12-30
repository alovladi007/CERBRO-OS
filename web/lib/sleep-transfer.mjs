// Rebuild both linear-model contrasts from released confusion matrices.
// Cassette used held-out folds. Telemetry used a full refit.
import {sha256} from './science.mjs';
import {evidence as linear} from './sleep-linear-evidence.mjs';
import {evidence as stagePairs} from './sleep-linear-stages-evidence.mjs';
import {telemetry} from './sleep-telemetry-evidence.mjs';
import {verifiedSleepCheckpoint,sleepCheckpointDigest} from './sleep-checkpoint.mjs';
import {verifiedSleepCoverage,sleepCoverageDigest} from './sleep-coverage.mjs';

const pins=Object.freeze({
  // The three module hashes refer to JSON.stringify of their exported objects.
  linear:'7e529da58bbaae5e85fafa19e87d7b9f0f8409525e39197f701647a4bbd6803c',
  paired:'8eede26d65471847625652e0910b7dd6053f0491bc0e24c9bc7374c1b7efe01c',
  telemetry:'c81aa28d770ee7938d62958d1fa573a834dbd890bfe15c82ccb60f142f31437e',
  // These are hashes of the complete offline JSON receipts and protocol.
  checkpoint:sleepCheckpointDigest,coverage:sleepCoverageDigest,
  plan:'da7d0d96c652442367ddd5d9b9d66d1e3584787a70eeb1952c4e221dab683ce0'
});
const check=ok=>{if(!ok) throw Error('Sleep comparison inputs do not agree with the reviewed evidence.');};
const near=(a,b)=>check(Math.abs(a-b)<1e-12);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const names=['W','1','2','3+4','R'];
const freeze=obj=>{
  if(obj && typeof obj==='object') {Object.values(obj).forEach(freeze);Object.freeze(obj);}
  return obj;
};

function population(scope,validation) {
  const {combined,eeg}=scope.models;
  const pairs=scope.paired??scope.pairs['combined-eeg'];
  const rows=names.map((stage,i)=>{
    const before=eeg.confusion[i],after=combined.confusion[i],epochs=sum(before);
    const {corrected,lost,bothCorrect,bothWrong}=pairs.stages[i];
    check(epochs>0 && epochs===sum(after) && epochs===corrected+lost+bothCorrect+bothWrong);
    check(before[i]===bothCorrect+lost && after[i]===bothCorrect+corrected);
    const netCorrect=after[i]-before[i];
    if(validation) {
      const r=validation[i];
      check(r.corrected===corrected && r.lost===lost && r.epochs===epochs);
      near(netCorrect/epochs,r.pooled.value);
    }
    return {stage,epochs,netCorrect,corrected,lost,share:epochs/pairs.windows,gain:netCorrect/epochs};
  });
  const netCorrect=sum(rows.map(r=>r.netCorrect));
  check(sum(rows.map(r=>r.epochs))===pairs.windows);
  near(netCorrect/pairs.windows,combined.accuracy-eeg.accuracy);
  return {epochs:pairs.windows,netCorrect,rows};
}

function compare(c,t) {
  const stages=c.rows.map((a,i)=>{
    const b=t.rows[i];
    return {stage:a.stage,cassetteShare:a.share,telemetryShare:b.share,
      cassetteGain:a.gain,telemetryGain:b.gain,
      composition:(b.share-a.share)*(a.gain+b.gain)/2,
      withinStage:(a.share+b.share)*(b.gain-a.gain)/2};
  });
  const total=fn=>sum(stages.map(fn));
  const cassetteGain=c.netCorrect/c.epochs,telemetryGain=t.netCorrect/t.epochs;
  const difference=telemetryGain-cassetteGain;
  const cassetteAtTelemetryMix=total(r=>r.telemetryShare*r.cassetteGain);
  const telemetryAtCassetteMix=total(r=>r.cassetteShare*r.telemetryGain);
  const sharesFirst={composition:cassetteAtTelemetryMix-cassetteGain,withinStage:telemetryGain-cassetteAtTelemetryMix};
  const gainsFirst={composition:telemetryGain-telemetryAtCassetteMix,withinStage:telemetryAtCassetteMix-cassetteGain};
  const symmetric={composition:total(r=>r.composition),withinStage:total(r=>r.withinStage)};
  for(const key of ['composition','withinStage']) near(symmetric[key],(sharesFirst[key]+gainsFirst[key])/2);
  near(symmetric.composition+symmetric.withinStage,difference);
  return {cassette:c,telemetry:t,cassetteGain,telemetryGain,difference,cassetteAtTelemetryMix,telemetryAtCassetteMix,
    equalStages:{cassette:total(r=>r.cassetteGain)/5,telemetry:total(r=>r.telemetryGain)/5},
    sharesFirst,gainsFirst,symmetric,stages};
}

// Each bound is an extremum of a linear expression in five unknown net counts.
// Center at no net change, then sum absolute worst-case shifts.
function missingBounds(full,coverage) {
  const {rated,stageResults}=coverage;
  const rows=stageResults.map(({rated:n,retained,excluded},i)=>{
    const row=full.telemetry.rows[i];
    check(row.epochs===retained && retained+excluded===n);
    return {share:n/rated,gain:row.netCorrect/n,radius:excluded/n};
  });
  const center=compare(full.cassette,{rows,epochs:rated,netCorrect:full.telemetry.netCorrect});
  const bound=(value,coefficient)=>{
    const spread=sum(rows.map((r,i)=>r.radius*Math.abs(coefficient(r.share,full.cassette.rows[i].share))));
    return [value-spread,value+spread];
  };
  const bounds={
    telemetryGain:bound(center.telemetryGain,t=>t),difference:bound(center.difference,t=>t),
    telemetryAtCassetteMix:bound(center.telemetryAtCassetteMix,(_,c)=>c),
    composition:bound(center.symmetric.composition,(t,c)=>(t-c)/2),
    withinStage:bound(center.symmetric.withinStage,(t,c)=>(t+c)/2)
  };
  const excluded=rated-full.telemetry.epochs;
  near(bounds.telemetryGain[0],(full.telemetry.netCorrect-excluded)/rated);
  near(bounds.telemetryGain[1],(full.telemetry.netCorrect+excluded)/rated);
  return {telemetryEpochs:rated,excluded,bounds};
}

export async function verifiedSleepTransfer(cassette=linear,paired=stagePairs,target=telemetry) {
  // Take all snapshots before the first await.
  const encoded=[cassette,paired,target].map(x=>JSON.stringify(x));
  const [a,b,t]=encoded.map(x=>JSON.parse(x));
  const [hashes,checkpoint,coverage,digest]=await Promise.all([
    Promise.all(encoded.map(x=>sha256(x))),verifiedSleepCheckpoint(undefined,undefined,t),
    verifiedSleepCoverage(undefined,t),sha256(JSON.stringify(pins))
  ]);
  check(hashes[0]===pins.linear && hashes[1]===pins.paired && hashes[2]===pins.telemetry);
  check(a.plan===b.sourcePlan && a.featuresSha256===checkpoint.featuresSha256);
  const retained={};
  for(const scope of ['full','sleepContext']) {
    // The context table only repeats Wake. No non-wake stage was dropped.
    const reference=scope==='full' ? b.scopes.full : [b.scopes.sleepContext[0],...b.scopes.full.slice(1)];
    const c=population(a.scopes[scope],reference),test=population(t.scopes[scope]);
    check(test.epochs===checkpoint.scopes[scope].epochs);
    retained[scope]=compare(c,test);
  }
  return freeze({schema:'cerebro-sleep-transfer-browser-v1',digest,pins,retained,
    allRatedSensitivity:missingBounds(retained.full,coverage),
    attribution:a.attribution,doi:a.doi,license:a.license});
}

export function transferProfile(report,scope,mix) {
  check(['full','sleepContext'].includes(scope) && ['observed','cassette','telemetry','equal'].includes(mix));
  const r=report.retained[scope];
  const stages=r.stages.map(s=>{
    const shared={cassette:s.cassetteShare,telemetry:s.telemetryShare,equal:0.2}[mix];
    const first=shared??s.cassetteShare,second=shared??s.telemetryShare;
    return {...s,first,second,contribution:second*s.telemetryGain-first*s.cassetteGain};
  });
  const cassette=sum(stages.map(s=>s.first*s.cassetteGain));
  const telemetry=sum(stages.map(s=>s.second*s.telemetryGain));
  near(telemetry-cassette,sum(stages.map(s=>s.contribution)));
  return {cassette,telemetry,difference:telemetry-cassette,stages};
}
