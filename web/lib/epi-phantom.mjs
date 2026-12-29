// A single, release-bound public dataset. The scanner image is never requested by this route.
import { sha256 } from './science.mjs';
import { epiReportText } from './epi-phantom-evidence.mjs';

const repo='https://github.com/alovladi007/CERBRO-OS/blob/';
const plan='61f2ca8fb5b5cedab9b323087f7d554eabdec529';
const revision='f049735a71247420f338fe5bb640c236fe10ef38';
const source='db43ca0eb71060163c98c24d98f3f65c6145664d';
const image='sub-phantom02/func/sub-phantom02_task-rest_acq-voxelsize555_bold.nii.gz';
export const epiDigest='6dc9f9fb459b28da75d4f8bdc7e55540d47fdcc1e855288bdb36ff09f9e55193';
export const epiLinks=Object.freeze({
  plan:repo+plan+'/docs/EPI-WATER-PHANTOM-PLAN.md',
  results:repo+revision+'/docs/EPI-WATER-PHANTOM-RESULTS.md',
  report:repo+revision+'/docs/EPI-WATER-PHANTOM-RESULTS.json',
  reader:repo+revision+'/scripts/epi_water_source.py',
  run:repo+revision+'/scripts/epi_water_phantom.py',
  bids:'https://bids-specification.readthedocs.io/en/v1.2.0/04-modality-specific-files/01-magnetic-resonance-imaging-data.html',
  dataset:'https://openneuro.org/datasets/ds000172/versions/1.0.1',
  release:'https://github.com/OpenNeuroDatasets/ds000172/blob/'+source+'/README',
  paper:'https://doi.org/10.1371/journal.pone.0148393',
  license:'https://opendatacommons.org/licenses/pddl/1-0/'
});

export const grids=Object.freeze({aligned:'Rigid realignment',native:'Native grid'});
const check=ok=>{if(!ok) throw new Error('Inconsistent EPI phantom report or selection.');};
const below=(x,limit)=>Number.isFinite(x)&&x>=0&&x<limit;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sum=xs=>xs.reduce((a,b)=>a+b,0);

export function reconcileEpi(r) {
  check(r.schema==='cerbro-epi-water-phantom-v1' && r.status==='checked' &&
    r.dataset==='ds000172' && r.release==='1.0.1' && r.license==='PDDL 1.0' &&
    r.protocolCommit===plan && r.sourceCommit===source && r.files[image].bytes===14973738 &&
    r.files[image].sha256==='d22a5460c5344baaf347cbbafa47f9c3399d8a5230570dd50ace6ec19790d0b3');
  const {geometry:g,nativeQc:q,timing:t,mask:m,realignment:a}=r;
  const {censor:c}=a;
  check(same(g.shape,[64,64,24,150]) && same(g.voxelMm,[5,5,5]) && g.trSeconds===3 &&
    g.fieldTesla===3 && g.sliceAxisInHeader===null && g.sliceCode===0 &&
    t.slices===g.shape[2] && t.targetSeconds===g.trSeconds/2 &&
    t.missingExplicitDirectionRejected===true && t.resolved==='k' && t.reversedOrder==='sensitivity only');
  const frames=g.shape[3], sectors=m.sectorVoxels.length;
  check(sectors===8 && m.sectorVoxels.every(n=>Number.isInteger(n)&&n>=64) &&
    same(m.sectorVoxels,a.commonVoxels) && sum(a.commonVoxels)===q.voxels &&
    m.componentVoxels>=q.voxels && m.fitMaskVoxels>=q.voxels && m.fitMaskVoxels>=a.fitVoxels);
  check(q.differences===frames-1 && q.differences===c.differences &&
    Number.isFinite(q.meanIntensity) && below(q.meanDvars,5) &&
    below(q.maxMeanError,1e-7) && below(q.maxDvarsError,1e-7) && below(c.maxFdError,1e-7));
  check(a.status==='fitted' && a.referenceIndex===4 && c.referenceKept===true &&
    Number.isFinite(a.minFittedCorrelation) && a.minFittedCorrelation>=a.minCorrelation && a.minFittedCorrelation<=1 && a.minCorrelation===.9 &&
    below(a.maxAbsTranslationMm,a.maxTranslationMm) && a.maxTranslationMm===6 &&
    below(a.maxAbsRotationRad,a.maxRotationRad) && a.maxRotationRad===.1);
  check(c.radiusMm===50 && c.fdLimitMm===.5 && c.initialDiscard===4 && c.additionalRejected===0 &&
    c.retained===frames-c.initialDiscard-c.additionalRejected &&
    [c.medianFdMm,c.p95FdMm,c.maxFdMm].every(Number.isFinite) &&
    c.medianFdMm>=0 && c.medianFdMm<=c.p95FdMm && c.p95FdMm<=c.maxFdMm && c.maxFdMm<=c.fdLimitMm);
  const counts=r.nativeOrders.k.attrition;
  check(counts.inputFrames===frames && counts.sourceRejected===c.initialDiscard &&
    counts.extraGuard===0 && counts.edge===2 && counts.unsupported===2 &&
    counts.retained===c.retained-counts.edge-counts.unsupported);
  for(const orders of [r.nativeOrders,a.orders]) {
    check(same(Object.keys(orders).sort(),['k','k-']));
    for(const row of Object.values(orders)) {
      check(same(row.attrition,counts) && row.pairedDifferences===counts.retained-1 &&
        row.meanDvarsUnshiftedAndTimed.length===2 && row.meanDvarsUnshiftedAndTimed.every(x=>below(x,5)) &&
        row.meanDvarsUnshiftedAndTimed[0]===orders.k.meanDvarsUnshiftedAndTimed[0] &&
        row.sectorRmsShift.length===sectors && row.sectorRmsShift.every(x=>below(x,.4)));
      if(orders===r.nativeOrders) {
        check(row.probes===3*t.slices*counts.retained && below(row.maxProbeError,1e-7) &&
          !Object.hasOwn(row,'correlations'));
      } else {
        const corr=row.correlations;
        check(row.status==='checked' && below(row.maxUnshiftedError,1e-7) &&
          corr.edges===sectors*(sectors-1)/2 && corr.residualDf===counts.retained-8 &&
          Number.isFinite(corr.condition) && corr.condition>=1 && corr.condition<=1e6 &&
          below(corr.maxIndependentCorrelationError,1e-8) &&
          below(corr.meanAbsoluteChange,.1) && below(corr.maxAbsoluteChange,.1) &&
          corr.maxAbsoluteChange>=corr.meanAbsoluteChange);
      }
    }
  }
  check(a.maxControlDifferenceBetweenOrders===0);
  return r;
}

function freeze(value) {
  if(value && typeof value==='object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function comparison(report,grid,sector) {
  check(typeof grid==='string' && Object.hasOwn(grids,grid) &&
    Number.isInteger(sector) && sector>=1 && sector<=8);
  const orders=grid==='aligned'?report.realignment.orders:report.nativeOrders;
  const primary=orders.k, reversed=orders['k-'];
  const [control,increasing]=primary.meanDvarsUnshiftedAndTimed;
  const alternate=reversed.meanDvarsUnshiftedAndTimed[1];
  const rows=report.mask.sectorVoxels.map((voxels,i)=>({
    sector:i+1, voxels, increasing:primary.sectorRmsShift[i], reversed:reversed.sectorRmsShift[i],
    // Bit order from the offline runner. Stored voxel coordinates carry no anatomical labels.
    half:[1,2,4].map(bit=>i&bit?'upper':'lower')
  }));
  return {grid,sector,rows,selected:rows[sector-1],pairedDifferences:primary.pairedDifferences,
    dvars:{control,increasing,reversed:alternate,difference:alternate-increasing},
    correlations:grid==='aligned' ? [primary.correlations,reversed.correlations] : null};
}

function sectorCsv(report,grid) {
  const header='dataset,release,report_sha256,grid,sector,i_half,j_half,k_half,voxels,targets,rms_increasing,rms_reversed';
  const lines=comparison(report,grid,1).rows.map(row=>[
    report.dataset,report.release,epiDigest,grid,row.sector,...row.half,row.voxels,
    report.nativeOrders.k.attrition.retained,row.increasing,row.reversed
  ].join(','));
  return [header,...lines,''].join('\r\n');
}

// Return only immutable, verified evidence. Computed views share no mutable state.
export async function verifiedEpi(text=epiReportText) {
  check(typeof text==='string' && await sha256(text)===epiDigest);
  const report=freeze(reconcileEpi(JSON.parse(text)));
  return Object.freeze({text,report,
    review:(grid='aligned',sector=1)=>comparison(report,grid,sector),
    csv:grid=>sectorCsv(report,grid)});
}
