// Public, retrospective file-format and toolchain evidence only. No validator or intake action.
import {camriValidationText,bidsToolchainText} from './camri-validation-evidence.mjs';
import {sha256} from './science.mjs';

export const camriValidationDigest='8f6f9e77e9f4264e43d8df854c41b8f0460f4e7848ef15b12642ddfd1fba613e';
export const bidsToolchainDigest='d2208cafa1f735bbb0f51e8faadf6bb15cbbf2b72442a554587ac4ddd08e9b5b';

function requireTrue(ok) {
  if(!ok) throw new Error('Inconsistent CAMRI evidence');
}

function frozen(value) {
  if(value && typeof value==='object') {
    for(const item of Object.values(value)) frozen(item);
    return Object.freeze(value);
  }
  return value;
}

function processCost(item) {
  return Number.isFinite(item.wallMillis) && item.wallMillis>0 && Number.isSafeInteger(item.peakKiB) && item.peakKiB>0;
}

function summarize(report,tools) {
  const {coverage:c,independentStructure:h,negativeControl:bad,validator:v,source}=report;
  const {distribution:d,embeddedSchema:s,nativeRuntime:runtime}=tools;
  requireTrue(report.schema==='cerebro-camri-bids-validation-v1' && tools.schema==='cerebro-bids-toolchain-v1' &&
    report.scope==='nonhuman-release-validation-only' && report.decision==='complete-no-errors' &&
    tools.scope==='static-after-validation' && tools.validationReceiptSha256===camriValidationDigest &&
    [report.processingCleared,tools.processingCleared,tools.invokedValidation,tools.independentlyRebuilt,
      source.publisherSha256].every(flag=>flag===false));
  requireTrue(source.accession==='ds002868' && source.tag==='1.0.1' && source.sourceKeys==='MD5E' &&
    source.commit==='19ea7dca900d73a1920998a0d8aa59ac5751a669' &&
    c.files===66 && c.bytes===23343133 && c.controlsOutsideBids===3 && c.inputFilesStable===true &&
    c.images===c.subjectCodes*c.sessionLabels && c.images===32 && c.matchedLegacyKeys===c.images &&
    h.gzipValid===c.images && h.nifti1+h.nifti2===c.images &&
    [h.gzipFailure,h.headerFailure,h.lengthMismatch].every(n=>n===0));
  requireTrue(v.matchingFindings===true && v.niftiHeaderChecks===true && v.exitCode===0 &&
    v.runs.length===2 && v.runs.every(item=>item.exitCode===0 && processCost(item)) &&
    !Object.keys(v.errors).length && bad.exitCode===16 && bad.unreadableHeaderErrors===1 && processCost(bad));
  requireTrue(v.version===d.validator && v.wheelSha256===d.wheelSha256 && v.scriptSha256===d.scriptSha256 &&
    v.deno===runtime.version && v.denoSha256===runtime.executableSha256 && runtime.name==='deno' &&
    s.sourceAndLiteralAgree===true && v.schemaVersion===s.version && v.schemaBidsVersion===s.bidsVersion &&
    source.declaredBidsVersion===s.dataDeclaredVersion && s.bidsVersion!==s.dataDeclaredVersion &&
    v.matchesDeclaredBidsVersion===false && s.declaredVersionMatches===false);
  const warnings=[
    ['SIDECAR_KEY_RECOMMENDED','Recommended image metadata'],
    ['JSON_KEY_RECOMMENDED','Recommended JSON fields'],
    ['README_FILE_MISSING','Missing README'],
  ].map(([code,label])=>({code,label,count:v.warnings[code]}));
  requireTrue(Object.keys(v.warnings).length===warnings.length &&
    warnings.every(row=>Number.isSafeInteger(row.count) && row.count>0));
  const warningTotal=warnings.reduce((sum,row)=>sum+row.count,0);
  return {warnings,warningTotal,metadataFiles:c.files-c.images};
}

export async function verifiedCamriValidation(validationText=camriValidationText,toolchainText=bidsToolchainText) {
  requireTrue([validationText,toolchainText].every(t=>typeof t==='string' && t.length>0 && t.length<16384));
  const [first,second]=await Promise.all([sha256(validationText),sha256(toolchainText)]);
  requireTrue(first===camriValidationDigest && second===bidsToolchainDigest);
  const validation=JSON.parse(validationText),toolchain=JSON.parse(toolchainText);
  return frozen({validation,toolchain,validationText,toolchainText,...summarize(validation,toolchain)});
}

export function camriProcess(evidence,choice) {
  requireTrue(choice==='first' || choice==='second' || choice==='damaged');
  const control=choice==='damaged';
  const row=control ? evidence.validation.negativeControl : evidence.validation.validator.runs[choice==='first'?0:1];
  return Object.freeze({
    label:control?'Damaged header':choice==='first'?'First pass':'Second pass',
    generated:control,exitCode:row.exitCode,wallMillis:row.wallMillis,peakKiB:row.peakKiB,
    releaseFiles:control?0:evidence.validation.coverage.files,
    headerErrors:control?row.unreadableHeaderErrors:0,
    releaseWarnings:control?null:evidence.warningTotal,
  });
}
