# CERBRO-OS research ecosystem — implementation increment

Owner-approved direction: OpenNeuro-first, AWS us-east-1, commercial-grade platform and a
separately governed noncommercial research initiative. This PR is stacked on stabilization
PR #12, not a production release. CERBRO Research and CERBRO Technologies are proposed
operating structures, not registered entities or proof of BDSP eligibility.

## Data intake and governance
- OpenNeuro first: [AWS public registry](https://registry.opendata.aws/openneuro/) lists CC0
  and the public S3 bucket in us-east-1. [OpenNeuro documentation](https://docs.openneuro.org/user_guide.html)
  describes exact snapshots and source Git hashes.
- DANDI and the other 15 repository entries (including BDSP) are discovery only; inspect each exact release's
  license, consent, access tier and purpose. BDSP is explicitly restricted; its
  [noncommercial policy](https://bdsp.io/about/noncommercial-access-policy/) does not authorize
  commercial product development or commercial validation. No raw restricted data, derived
  features, trained weights or results may cross planes automatically.
- No research account, credentials, DUA, restricted job worker, protected environment or
  commercial license has been obtained. Changing a browser selection or JSON field cannot
  grant permission. The public/static app never offers a restricted data import or approval.
  The CLI is an operator tool; JSON attestation is not authenticated institutional authorization.
- The current browser workbench is synthetic-only. Policy functions govern the new pilot
  interfaces, not every legacy upload path. Do not use the public Pages deployment for
  restricted or personally identifiable data, including restricted derivatives.

## OpenNeuro version-pinned metadata workflow

1. Use Dataset discovery to search OpenNeuro and export a candidate with accession and
   exact published version. This marks the dataset as pending review, not approved.
2. In the approved operator environment, independently review the exact source snapshot
   and Git hash, dataset license, study consent, privacy/de-identification, intended scope
   and any restrictions. CC0 at repository level alone is insufficient. Escalate absent,
   unclear or non-CC0 dataset metadata. This narrow pilot only accepts CC0 raw BIDS.
3. Obtain the **public** dataset's metadata-only Git repository using the documented
   source method (OpenNeuro's official read-only mirror is documented in its
   [FAQ](https://docs.openneuro.org/faq)). Do not use Git-annex get, fetch participant data,
   or copy restricted data into the app or code repository. A bare metadata clone
   is sufficient; keep it outside the served webroot and Git project.
4. Store the human-approved review record privately, outside version control. Example
   schema below has placeholders and must not be used as a real authorization.

```json
{
  "schema": "cerebro-openneuro-review-v1",
  "repository": "openneuro",
  "accession": "ds000001",
  "version": "1.0.0",
  "sourceUrl": "https://openneuro.org/datasets/ds000001/versions/1.0.0",
  "commit": "REVIEWED_SNAPSHOT_40_HEX_GIT_HASH",
  "license": "CC0-1.0",
  "publicSnapshot": true,
  "privacyCleared": true,
  "commercialUseCleared": true,
  "restrictions": "none",
  "purpose": "metadata-inventory",
  "reviewer": "AUTHORIZED-REVIEWER-ID",
  "reviewedOn": "YYYY-MM-DD",
  "expiresOn": "YYYY-MM-DD"
}
```

5. Run `npm run openneuro:inventory -- LOCAL_GIT_CLONE PRIVATE.review.json` as the
   operator. This validates the attestation, matches exact Git tag to reviewed
   commit, reads the committed description and file tree, and emits counts and
   SHA-256 fingerprints; it never checks out/reads EEG, MRI or other payloads.
   File counts are not verified clinical cohort size. The report contains no
   participant paths. This is not full BIDS validation, snapshot authenticity
   verification against the live source, or permission to use data for training.
6. The next increment must add BIDS Validator and verified file-level manifests;
   download only approved subsets via version-specific documented instructions,
   with budgets, storage checksums and a subject/session split audit.

## Twelve workbenches (first computational increment)

Each has a bounded synthetic reference, two perturbation levels, comparison plot,
metrics, export and v2 provenance records. Metrics are checked against independently
generated Python fixtures for 36 scenarios. Existing tools are linked, not duplicated.

| Lab | Implemented synthetic experiment | Next real-data milestone (requires authorization) |
|---|---|---|
| Signal reliability | RMSE, peak error, injected artifacts | BIDS EEG quality and cross-site evaluation |
| Multimodal intelligence | Pearson paired-feature correlation | MRI/EEG aligned subject/session feature extraction |
| Brain digital twin | Fit versus held-out affine calibration | Repeat-session model, uncertainty and hardware qualification |
| Foundation models | Masked interpolation versus mean baseline | Self-supervised encoder and benchmark suite |
| BCI | Fixed threshold held-out session shift | Motor-imagery features and subject-held-out decoder comparison |
| Epilepsy | Binary event detection performance | EEG event intervals and false alarms/hour |
| Sleep | Epoch agreement and Cohen kappa | Annotated PSG staging and external validation |
| Pediatric | Age-stratified residuals | Age-aware cohorts and pediatric consent review |
| Neurocritical care | Synthetic low-amplitude burden | Validated EEG suppression measurements and outcome research |
| Neurodegeneration | Within-subject longitudinal slopes | Longitudinal multimodal cohort models |
| Stroke | Rank-based AUC with ties | MRI/metabolomics risk and lesion studies |
| Neuro-oncology | Dice and Jaccard mask overlap | Tumor segmentation, radiogenomics, survival |

These are method demonstrations, not clinical validation, full implementations of
the laboratories, pretrained brain models or evidence of performance on real patients.

## AWS separation, before any deployment

See [AWS storage baseline](../deploy/aws/README.md). The baseline is unprovisioned;
PR #12 release gates still apply. Next phases: independently operated AWS accounts,
private networking, account-specific role and key policies, external alert routing,
budget and restore drill; PostgreSQL enterprise API only after stabilization.
