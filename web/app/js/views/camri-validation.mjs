import {$,download,esc,metric,notice,pageHead} from '../ui.mjs';
import {bidsToolchainDigest,camriProcess,camriValidationDigest,verifiedCamriValidation}
  from '../../../lib/camri-validation.mjs';

const number=n=>n.toLocaleString('en-US');
const external=(url,text)=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(text)+'</a>';
const fingerprint=(label,value)=>'<p><strong>'+esc(label)+'</strong><br><code class="review-digest">'+esc(value)+'</code></p>';

function findings(evidence,choice) {
  const row=camriProcess(evidence,choice);
  const result=row.generated ?
    '<h3>Damaged header rejected as expected</h3><p>One generated image had a valid filename and an unreadable NIfTI header. '+
    'The validator reported one <code class="review-digest">NIFTI_HEADER_UNREADABLE</code> error. '+
    'This separate control tests whether header checks were active. It used no release images.</p>' :
    '<h3>'+row.label+' · '+row.releaseFiles+' files checked</h3><p>The validator found <strong>0 errors</strong> and '+
    '<strong>'+row.releaseWarnings+' warning instances</strong>. Both passes used the same files on the same host.</p>';
  return result+'<div class="metrics">'+metric('Exit code',row.exitCode,row.generated?'Rejected':'Completed')+
    metric('Elapsed time',(row.wallMillis/1000).toFixed(3)+' s','Process launch to exit')+
    metric('Peak memory',number(row.peakKiB)+' KiB','Resident memory')+'</div>';
}

function warningTable(evidence) {
  return '<section class="card" id="camri-warnings"><h2>Warnings in each full pass</h2>'+
    '<p>The validator can flag many recommended fields in one file. The counts below describe individual findings.</p>'+
    '<div class="table-wrap" role="region" aria-label="Release warning categories" tabindex="0">'+
    '<table aria-label="CAMRI warnings per full pass"><thead><tr><th scope="col">Finding</th>'+
    '<th scope="col" class="num">Instances</th><th scope="col">Validator code</th></tr></thead><tbody>'+
    evidence.warnings.map(row=>'<tr><td>'+esc(row.label)+'</td><td class="num">'+row.count+'</td>'+
      '<td><code>'+esc(row.code)+'</code></td></tr>').join('')+'</tbody></table></div>'+
    '<p>The '+external('https://openneuro.org/datasets/ds002868/versions/1.0.1','OpenNeuro listing')+
    ' showed <strong>2 warnings</strong>. We could not establish whether that report used the same rules or '+
    'counting method. No warnings were suppressed and no published files were repaired.</p></section>';
}

function software(evidence) {
  const {distribution:d,embeddedSchema:s,nativeRuntime:r,localCodeFiles}=evidence.toolchain;
  return '<section class="card" id="camri-tools"><h2>Separate software audit</h2>'+
    '<p>After validation, a separate checker compared the launcher, Deno '+esc(r.version)+' executable and '+
    'validator package with their recorded hashes. This check opened no MRI files and ran no validation.</p>'+
    '<div class="metrics">'+metric('Local code files',localCodeFiles,'Launcher and imports')+
    metric('Package files',d.recordEntriesChecked,'Matched wheel records')+
    metric('Project sources',d.mappedProjectFilesMatched,'Matched the official tag')+'</div>'+
    '<p>The checker compared the embedded JavaScript schema with its source JSON. One test value was written as '+
    '<code>1.0</code> in JSON and <code>1</code> in JavaScript. Only this spelling was normalized. '+
    'The resulting structures agreed.</p>'+
    '<p class="small">The '+external('https://github.com/bids-standard/bids-validator/releases/tag/'+d.validator,'upstream release')+
    ' and '+external('https://pypi.org/project/bids-validator-deno/3.1.1/#files','package publication record')+
    ' identify the distribution. The audit did not rebuild the program or verify every dependency independently.</p>'+
    '<details id="camri-tool-hashes"><summary>Software and schema fingerprints</summary>'+
    fingerprint('Launcher SHA-256',evidence.toolchain.validationLauncherSha256)+fingerprint('Deno SHA-256',r.executableSha256)+
    fingerprint('Wheel SHA-256',d.wheelSha256)+fingerprint('Validator JavaScript SHA-256',d.scriptSha256)+
    fingerprint('Normalized schema SHA-256',s.normalizedSha256)+
    fingerprint('Software report SHA-256',bidsToolchainDigest)+'</details>'+
    '<div class="actions"><button id="camri-tool-export" type="button" class="btn">Export software report JSON</button></div>'+
    '</section>';
}

export async function renderCamriValidation(main) {
  let evidence;
  try {
    evidence=await verifiedCamriValidation();
  } catch {
    main.innerHTML=notice('The two CAMRI reports could not be verified. Reopen a complete release before reviewing the results.','warn');
    return;
  }
  const {coverage:c,source,validator:v,independentStructure:h,planSha256}=evidence.validation;
  main.innerHTML=pageHead('Multimodal research · File validation','CAMRI mouse MRI',
    'Two checks of one public release found no BIDS errors. Recommended metadata accounted for most warnings.',
    '<a class="btn" href="#research-labs">Research laboratories</a>')+
    '<div id="camri-review" class="stack"><section class="card"><h2>What the validator checked</h2>'+
    '<p class="result-big">'+c.files+' <small>files in each pass</small></p>'+
    '<p>'+c.images+' compressed images and '+evidence.metadataFiles+' metadata files covered '+c.subjectCodes+
    ' mouse codes across '+c.sessionLabels+' sessions. The scans used different acquisition methods. '+
    'This check measures file structure only.</p>'+
    notice('<strong>Different BIDS versions.</strong> The dataset declares BIDS '+esc(source.declaredBidsVersion)+
      '. Validator '+esc(v.version)+' used schema '+esc(v.schemaVersion)+', which implements BIDS '+esc(v.schemaBidsVersion)+'.','warn')+
    '<label class="field">Validation process<select id="camri-inspect" aria-controls="camri-finding">'+
    '<option value="first">First full pass</option><option value="second">Second full pass</option>'+
    '<option value="damaged">Generated damaged header</option></select></label>'+
    '<div id="camri-finding" role="status" aria-atomic="true"></div>'+
    '<p class="small muted">The damaged header was rejected in a separate control. It is outside the release counts.</p>'+
    '<div class="actions"><button id="camri-export" type="button" class="btn primary">Export validation JSON</button></div>'+
    '</section>'+warningTable(evidence)+
    '<section class="card"><h2>File integrity and limits</h2>'+
    '<p>The release contained '+number(c.bytes)+' bytes. All '+c.matchedLegacyKeys+
    ' images matched the published sizes and legacy MD5 checksums. An independent reader verified '+h.gzipValid+
    ' gzip streams and '+h.nifti1+' NIfTI-1 headers with matching body lengths. Three Git and DataLad controls were checked separately.</p>'+
    '<p>The local SHA-256 can identify these files in a later comparison. The publisher supplied no matching SHA-256 for '+
    'the images. File checks cannot establish anatomical quality or grant permission to process the data.</p>'+
    notice('<strong>Both human EEG candidates remain on hold.</strong> This mouse MRI check does not clear '+
      '<a href="#research-labs/brainvision">BrainVision ds004148</a> or EDF ds007558 for analysis.','warn')+
    '<details id="camri-release-hashes"><summary>Release and report fingerprints</summary>'+
    fingerprint('Release commit',source.commit)+fingerprint('Frozen protocol SHA-256',planSha256)+
    fingerprint('Local file set SHA-256',c.materializedSha256)+
    fingerprint('Validation report SHA-256',camriValidationDigest)+'</details></section>'+
    software(evidence)+
    '<section class="card"><h2>Source and verification</h2>'+
    '<p>Hsu et al. (2021), '+external('https://doi.org/10.18112/openneuro.ds002868.v1.0.1','CAMRI Mouse Brain MRI Data')+
    ' · OpenNeuro '+esc(source.accession)+' v'+esc(source.tag)+' · '+external('https://creativecommons.org/publicdomain/zero/1.0/','CC0')+'.</p>'+
    '<p>Both public reports were checked against their SHA-256 fingerprints in this browser. The exports preserve the '+
    'original report bytes. This page does not download images, run the validator or authenticate the operator.</p></section></div>';
  const root=$('#camri-review',main), inspect=$('#camri-inspect',root), finding=$('#camri-finding',root);
  const refresh=()=>{finding.innerHTML=findings(evidence,inspect.value);};
  inspect.onchange=refresh;
  $('#camri-export',root).onclick=()=>download('CAMRI-VALIDATION.json',evidence.validationText);
  $('#camri-tool-export',root).onclick=()=>download('BIDS-TOOLCHAIN.json',evidence.toolchainText);
  refresh();
}
