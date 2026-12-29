# Are stage changes harder after matching the stage and night?

## Question and scope

The [published transition analysis](SLEEP-TRANSITIONS-PLAN.md) counts errors when the technician's rating changes. Different stages may occur with different frequencies at changes and during stable periods. For the frozen combined EEG and horizontal EOG classifier, how much excess disagreement with the rating remains after comparing like stages within each recording?

This is a secondary descriptive analysis of already studied nights. The earlier aggregate transfer and transition results are public. Freeze the following comparisons before examining the new night-level contrasts. No new participants, labels, target fitting, model selection, threshold optimization or selection by performance. A rating change refers to the current reference stage differing from its predecessor. It reveals neither an underlying physiological boundary nor a technician error.

## Source and checks before estimation

Use Kemp B (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, DOI 10.13026/C2X676, ODC Attribution 1.0. Read the existing private checksum-verified caches offline. Reproduce the [external transfer](SLEEP-TELEMETRY-PLAN.md) with the unchanged Cassette feature loader, dual linear solvers and Telemetry reader. Restrict fitting to all 153 Cassette nights from 78 people and evaluate only on all 44 Telemetry nights from 22 people. The two studies have different identifiers. Distinct file hashes cannot establish person identity across studies.

Stop before reporting new estimates if any of the following checks fail.

- Require the pinned release index, source feature digest, 408,916 training epochs, complete distinct recording and annotation hashes, two nights per target person, all original exclusions, 45,446 complete target epochs, 430 trailing seconds and 39,835 retained epochs. Retain the earlier scoring and calibration decisions, including pooling deep stages 3 and 4.
- Require the original QR and normal equation predictions to agree for every epoch and model. Reconcile all four pooled full-recording confusion matrices, all paired correctness counts by stage, both transition-group confusion matrices for each group, and all 25 ordered transition cells with their four joint counts.
- Use the original published, independently read EDF audit as the calibration and alignment reference. This low-memory replay checks the same input hashes and frozen reader code. It does not independently reread signals with MNE. Verify original 30-second positions. Pair only adjacent retained epochs in the same night. Count the first retained epoch and any epoch after a gap as unpaired. Require unpaired, change and stable to partition every retained epoch.
- Require at least one change and one stable epoch in each night for the crude comparison. Independently check stratified counts using the original grid, and check weighting against a direct calculation. Export only aggregate results. Never save identifiers, rows, signals, dates, predictions or participant or night estimates.

## Weighting and support

The outcome is one for a wrong combined-model stage and zero for agreement with the current reference stage. Use the entire recording. In each night, define the crude contrast as the error proportion at changes minus the error proportion during all stable epochs.

For the **primary contrast**, stratify each night by current reference stage. In a stratum with C changes and S stable epochs, changes are supported exactly when C > 0 and S > 0. All such changes enter the comparison. Estimate their comparator error proportion using all S stable epochs in that stratum, including stable epochs before and after a change. Weight each eligible stratum in proportion to C. Compute the error proportion across supported changes minus this standardized stable error proportion. There is no rounding, nearest-neighbor selection, minimum duration or pooling across nights.

For one prespecified **sensitivity comparison**, additionally stratify by quarter of the original recording. Assign the zero-based original epoch position i to floor(4 × (i + 0.5) / L), with L the original count of complete epochs before exclusions. Pairing still follows immediate adjacency across quarter boundaries. The current epoch determines the stratum. No other time partitions or models will be searched.

For each design, report the support fraction, supported and unsupported change counts, stable comparators, unpaired counts and numbers of supported strata and nights. Report both overall counts and counts by stage. Distinguish the change in composition caused by excluding unsupported changes from the effect of reweighting controls. Compare supported changes against all stable epochs in that night as well as against the standardized stable comparator. Report the paired shift from this intermediate contrast to the standardized one.

For **bounds over all changes**, keep every observed change outcome. Use the observed same-stratum stable rate wherever available. For each unsupported change allow a comparator error probability anywhere from zero to one. The lowest possible excess assigns all missing comparators an error, the highest assigns none. Divide by all changes in each night. Report these endpoints even if support is incomplete. If a night has zero supported changes, retain it in the bounds and withhold that design's supported point estimates and intervals altogether. Never silently drop a night or person.

## Uncertainty and limits

Average both nights equally within each person, then weight all 22 people equally. Report absolute percentage-point differences. For estimates, support fractions and each endpoint of the bounds, use paired 95% percentile intervals from 10,000 whole-person draws with replacement using NumPy default_rng seed 820. Share indices across designs and verify direct resampling against multiplicity weights. The bounds describe missing comparator support. The bootstrap intervals describe sampling variation of individual estimates and bound endpoints. They do not supply simultaneous coverage or a confidence set for an unidentified effect.

The analysis conditions on fixed models, historical ratings, observed epochs and these recording protocols. Correlation, unequally long segments, sparse comparators, changing signal quality and timing within a quarter can still matter. The contrasts are descriptive. They cannot show what would have happened without a stage change, identify scoring quality, assess medication or establish clinical utility.

## Frozen SHA-256 references

| Artifact | SHA-256 |
| --- | --- |
| Release index | `1bc88e19e2e921f7851d7cf61e31ceb8f6d670211ca546a323e9db5a77525edf` |
| Ordered training features | `1b8753f01a3f2a8a808a0e6d43ecc3f36f1f1e64cbd209ff4f2f268d2d51ba7a` |
| scripts/sleep_cassette.py | `56fdce25473fa44e28e839c489c35477501491a8da4e86fba924e6aa4fa4cf0a` |
| scripts/sleep_linear.py | `20cedf21deadee577dfad832567cc08d3b673a184dd52706ba4876c10519983a` |
| scripts/sleep_telemetry.py | `5728458959d8e89b4bb24f5519f36061c4fbf86aa8d4151eaa7a531aea5883eb` |
| scripts/sleep_transitions.py | `67a48dc08b8d82f8f9f745e0127e9f69018d6b26eb05d54018a44e534676a02f` |
| web/lib/sleep-telemetry-evidence.mjs | `8d5d799c300d5b7c104927ede0406a0de0a8079f712ea33c0a4f2b8ba28dc990` |
| web/lib/sleep-transitions-evidence.mjs | `6a6e98ddda2b00dc770302742f02d9dd80ad27882e5aec27c668b2ff466ff474` |
