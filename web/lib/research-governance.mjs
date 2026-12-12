// Catalog discovery is not an entitlement. Browser pilot is public/synthetic only.
// No code in this module grants access to restricted datasets or creates a research boundary.
export const REPOSITORIES = Object.freeze([
  ['openneuro','OpenNeuro','MRI · fMRI · EEG · MEG · PET','https://openneuro.org/','Public snapshots; verify CC0 and consent at each version','open-candidate'],
  ['dandi','DANDI Archive','NWB · electrophysiology · calcium imaging','https://dandiarchive.org/','Check published version, asset access and license','review-required'],
  ['allen','Allen Brain Map','Atlas · cell types · microscopy','https://portal.brain-map.org/','Review dataset and resource terms','review-required'],
  ['physionet','PhysioNet','EEG · ECG · sleep','https://physionet.org/','Open and credentialed resources; inspect each license','review-required'],
  ['hcp','Human Connectome Project','MRI · connectivity','https://www.humanconnectome.org/','Data-use and access-tier review required','review-required'],
  ['tuh','Temple University EEG Corpus','Clinical EEG · seizures','https://isip.piconepress.com/projects/nedc/html/tuh_eeg/','Registration and terms required','review-required'],
  ['nsrr','National Sleep Research Resource','Polysomnography · longitudinal sleep','https://sleepdata.org/','Dataset-specific approval and agreements','review-required'],
  ['adni','ADNI','MRI · PET · biomarkers','https://adni.loni.usc.edu/','Application and data-use terms','review-required'],
  ['ukb','UK Biobank','Imaging · genetic · clinical','https://www.ukbiobank.ac.uk/','Research application, access and fees','review-required'],
  ['oasis','OASIS','MRI · aging','https://www.oasis-brains.org/','Review cohort-specific terms','review-required'],
  ['ebrains','EBRAINS','Brain atlases · simulation','https://www.ebrains.eu/','Review resource-specific terms','review-required'],
  ['ibl','International Brain Laboratory','Neural recordings · behavior','https://www.internationalbrainlab.com/','Review releases and dataset license','review-required'],
  ['neuromorpho','NeuroMorpho.Org','Neuronal morphology','https://neuromorpho.org/','Review dataset attribution and usage terms','review-required'],
  ['tcia','The Cancer Imaging Archive','Neuro-oncology imaging','https://www.cancerimagingarchive.net/','Review collection license and restrictions','review-required'],
  ['gdc','NCI Genomic Data Commons','Cancer genomics','https://portal.gdc.cancer.gov/','Open and controlled tiers; review each file','review-required'],
  ['braincode','Brain-CODE','Neurological cohorts','https://www.braincode.ca/','Application/access-tier review','review-required'],
  ['bdsp','Brain Data Science Platform','Clinical EEG · MRI · PSG · linked clinical data','https://bdsp.io/','Restricted noncommercial program; separate commercial licensing discussions required','restricted'],
].map(([id,name,modalities,url,terms,status])=>Object.freeze({id,name,modalities,url,terms,status})));

export const OPENNEURO_LICENSE_EVIDENCE = 'https://registry.opendata.aws/openneuro/';
export const SNAPSHOT_RE = /^\d+\.\d+\.\d+$/;
export const ACCESSION_RE = /^ds\d{6,}$/;
export const SHA_RE = /^[a-f0-9]{40}$/;
export function openNeuroCandidate(accession, version) {
  if (typeof accession!=='string' || typeof version!=='string' || !ACCESSION_RE.test(accession) || !SNAPSHOT_RE.test(version) || accession.length > 24 || version.length > 40)
    throw Error('Enter a published OpenNeuro accession and numeric snapshot version (e.g. ds000001, 1.0.0).');
  return { schema:'cerebro-dataset-candidate-v1', repository:'openneuro', accession, version,
    sourceUrl:`https://openneuro.org/datasets/${accession}/versions/${version}`,
    registryLicense:'CC0-1.0', licenseEvidence:OPENNEURO_LICENSE_EVIDENCE,
    region:'us-east-1', publicBucket:'s3://openneuro.org', status:'review-required' };
}
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
function validDate(v) { return typeof v==='string' && isoDate.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v; }
export function checkOpenNeuroReview(review, { today = new Date().toISOString().slice(0,10), plane = 'commercial' } = {}) {
  if (plane !== 'commercial') throw Error('Restricted research runtime is not provisioned. Public pilot only.');
  if (!review || review.schema !== 'cerebro-openneuro-review-v1' || review.repository !== 'openneuro')
    throw Error('Only explicit OpenNeuro snapshot reviews are accepted by this pilot.');
  const candidate = openNeuroCandidate(review.accession,review.version);
  if (review.sourceUrl !== candidate.sourceUrl || typeof review.commit!=='string' || !SHA_RE.test(review.commit) ||
      review.license !== 'CC0-1.0' || review.publicSnapshot !== true || review.privacyCleared !== true ||
      review.commercialUseCleared !== true || review.restrictions !== 'none' || review.purpose !== 'metadata-inventory')
    throw Error('Snapshot commit, public license, privacy clearance and specific intended use must be reviewed.');
  if (typeof review.reviewer!=='string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{1,79}$/.test(review.reviewer) ||
      !validDate(today) || !validDate(review.reviewedOn) || !validDate(review.expiresOn) ||
      review.reviewedOn > today || review.expiresOn < today || review.expiresOn < review.reviewedOn ||
      (Date.parse(review.expiresOn)-Date.parse(review.reviewedOn)) > 366*86400000)
    throw Error('A current dated operator review (maximum one year) is required.');
  return { ...candidate, commit:review.commit, review:{reviewer:review.reviewer,reviewedOn:review.reviewedOn,expiresOn:review.expiresOn},status:'operator-attested-metadata-only' };
}

/** Planning guard for future independent planes; never treats a repository name as clearance. */
export function transferDecision({ sourcePlane, destinationPlane, classification, authorization } = {}) {
  if (!['research','commercial'].includes(sourcePlane) || !['research','commercial'].includes(destinationPlane))
    return { allowed:false,reason:'Unknown plane' };
  if (sourcePlane !== destinationPlane) return { allowed:false,reason:'Cross-plane transfer disabled; independent external review required' };
  if (classification !== 'synthetic' && classification !== 'public-reviewed')
    return { allowed:false,reason:'Restricted, derived or unknown artifacts are not supported in this pilot' };
  if (sourcePlane === 'research') return { allowed:false,reason:'Research runtime not provisioned' };
  if (classification === 'public-reviewed' && authorization !== 'metadata-only')
    return { allowed:false,reason:'Only separately reviewed public metadata inventory is supported' };
  return { allowed:true,reason:'Synthetic or reviewed public metadata in commercial pilot only' };
}
