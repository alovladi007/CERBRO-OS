// Only the categorical export from the offline operator is accepted.
const keys=(o,list)=>o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===list.length && list.every(k=>Object.hasOwn(o,k));
const require=ok=>{if(!ok)throw Error('Choose an original categorical report.');};
export const LIMIT=2048;
const canonical=value=>value && typeof value==='object'
  ? '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+': '+canonical(value[k])).join(', ')+'}'
  : JSON.stringify(value);

function classify(item,coverage) {
  require(keys(item,['status','people','recordings']));
  const missing=coverage==='missing', person=item.people, data=item.recordings;
  require(missing ? person==='unknown' && data==='unknown' :
    ['unknown','noneListed','present'].includes(person) && ['noneListed','present'].includes(data));
  const observed=person==='present'||data==='present';
  const status=observed?'overlap':coverage!=='complete'||person==='unknown'?'unresolved':'noListedOverlap';
  require(item.status===status);
  return {people:person,recordings:data,coverage,status};
}

export function inspectExposure(bytes) {
  require(bytes instanceof Uint8Array && bytes.length>0 && bytes.length<=LIMIT);
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const report=JSON.parse(text);
  require(keys(report,['schema','checkpointMatched','protocolMatched','pretrainingCoverage','authorized',
    'identityVerified','requiresReview','probe','pretraining']));
  require(report.schema==='cerebro-exposure-screen-v1' && report.authorized===false &&
    report.identityVerified===false && report.protocolMatched===true && report.checkpointMatched===true);
  require(['complete','partial','missing'].includes(report.pretrainingCoverage));
  const probe=classify(report.probe,'complete'), pretraining=classify(report.pretraining,report.pretrainingCoverage);
  const flags=[probe.status,pretraining.status];
  const reason=flags.includes('overlap')?'overlap':flags.includes('unresolved')?'unresolved':'noListedOverlap';
  require(report.requiresReview===(reason!=='noListedOverlap') && canonical(report)+'\n'===text);
  return {probe,pretraining,reason};
}
