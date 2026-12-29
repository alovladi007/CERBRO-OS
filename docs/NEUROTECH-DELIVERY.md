# Neurotechnology delivery plan

## Implemented on the engineering branch

The browser workspace includes the existing research tools, an opt-in account and manual project sync pilot, per-channel affine calibration, content-addressed multichannel twin revisions, linear decoder replay, [windowed EDF and continuous EDF+ ingestion](EDF-WINDOW.md), qualification evidence export and verification, and a fixed public head-phantom replay. Registry data is local to each browser. Full study transfer and production device identity are outstanding.

## Repeat the phantom comparison

Open Engineering → Head-phantom replay and select Walking.npz from the extracted Cerebro-Phantom-Replay.zip. The module verifies the input fingerprint, applies the published kit's frozen ten-source fit to 15,360 samples per channel, and checks the counts and peak residuals against the independent Python output. Data credit: Downey and Ferris, OpenNeuro ds004784 v1.0.4, CC0, doi:10.3390/s23198214. Brain trained the model, Eyes set exploratory residual limits, and Walking tested transfer. The three conditions share a programmed waveform. Large residuals can reflect baseline shifts. The study does not identify failure of a production amplifier.

## Delivery sequence and acceptance

1. Qualify the full browser and Pages deployment. Exercise the deployed project prefix, cache update, EDF import, evidence export, reopen, mismatch rejection and a clean second browser. Verify CI and merge after acceptance.
2. [Inspect a decoder](DECODER-INSPECTION.md) with selected native-rate signals, optional event timing, editable weights and delays, aligned traces and failure interval navigation. Compare the [paired replay](EDF-DECODER-PLAN.md) with a known physical swap and a measured delay on an independently recorded complete instrument file.
3. Qualify a physical device twin. Register serial number, firmware, reference instrument, settings, units, synchronized inputs and measurements. Freeze after calibration and validation. Have a second engineer reproduce qualification on an independently acquired session. Extend timing, frequency response and noise models against measurements.
4. Enable team production operations. Introduce organization-owned projects, object storage, reviewer permissions, immutable releases, drift monitoring, rollback and tested restoration. Verify a release decision from a clean device.
5. Establish capacity and pilot value. Benchmark concurrent jobs, realistic lengths, memory, storage and tail latency on named deployment hardware. Run a paid pilot with a known regression and compare investigation time.
6. Extend model evaluation. The [exploratory PhysioNet benchmark](PHYSIONET-RESULTS.md) now runs locally. Compare a rights-cleared encoder on identical splits, reporting pretraining overlap and calibration burden.
7. [Circuit diffusion](CIRCUIT-DIFFUSION-RESULTS.md) now uses two versioned group graphs, explicit assumptions and an independent eigensolver. Next compare a model with separately measured dynamics on a rights-cleared neural benchmark. Gate precision-neurology workflows and patient-specific models on indication-specific data, external evaluation and appropriate clinical partners.
