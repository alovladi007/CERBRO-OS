# BDSP research integration — access and licensing gate

The [Brain Data Science Platform](https://bdsp.io/) provides a catalog of research datasets,
including Harvard EEG, BIND multimodal imaging, Human Sleep Project, pediatric PSG,
I-CARE continuous EEG, REGARDS metabolomics and Sleep Health Data Commons.

See the official [access instructions](https://bdsp.io/about/howto_accessdata/) and
[credentialing settings](https://bdsp.io/settings/credentialing/). The [controlled-access
noncommercial program](https://bdsp.io/about/noncommercial-access-policy/) is for approved bona fide research and does not grant industry users
commercial development, model training for products, validation or redistribution rights.
Seek a separate written commercial license from BDSP before using restricted recordings,
participant-level metadata, derived features or models for CERBRO-OS product development.
Inspect the exact dataset-version agreement for any openly licensed resource. Approval is not
transferable simply through an academic collaborator.

Recommended future integration:
1. A public metadata catalog of links and version IDs (no participant data).
2. Approved, isolated research compute alongside the authorized AWS storage access point.
3. Versioned manifests, dataset-specific entitlements, consent/governance and access expiry.
4. Patient/site/time-aware train, validation and independent test splits. Sessions and images are
   not independent people; never join cohorts by an unverified identifier.
5. Synthetic or explicitly commercial-compatible open-data fixtures for engineering and product tests.

Potential studies: EEG robustness and cross-site generalization, MRI/EEG multimodal research,
sleep-stage modeling, longitudinal neurophysiology and external research validation.
Clinical EEG is not a substitute for motor-intention BCI recordings or device bench data.
No data access, repository ingestion, training, or commercial use is enabled by this document.
Never upload controlled data into the public Pages workspace or GitHub.
