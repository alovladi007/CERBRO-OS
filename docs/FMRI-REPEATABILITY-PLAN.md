# Within-person repeatability of simultaneous EEG and fMRI connectomes

This is an exploratory follow-up to the previously analyzed
[paired EEG/fMRI cohort](CONNECTOME-RESULTS.md). The previous study averaged
sessions before predicting individual fMRI edges. Here we ask how much
session variability remains within a person. Preserve the original
prediction results and their negative interpretation.

## Frozen comparison

Use the full-duration Desikan connectivity archive for the primary fMRI
analysis. The secondary measurement is EEG imaginary coherency with all five
frequency bands weighted equally. Repeat these summaries on full-duration
Destrieux matrices if available. No threshold, model selection, participant
ranking or individual release is planned. Use [the existing archive pins](../scripts/connectome.lock.json).
Each full archive must contain the same documented 121 sessions from 72
people across the four acquisition groups. Check the participant labels
within groups, unique session names within each person, unique fMRI vectors,
atlas, dimensions and finiteness. Report exact source coverage. Missing
archives cannot be replaced by another atlas or shorter records.

Include all people with two or more sessions. Analyze each acquisition group
with at least five such people separately. Do not estimate repeatability for
the remainder. Report each group size and number of sessions independently
of eligibility. For each eligible person, average per-edge squared differences
over all unordered pairs of different sessions. Average these values equally
across people to obtain the within-person MSE. For each unordered pair of
different eligible people at that site, average per-edge squared differences
across all cross-person session combinations. Average equally over the person
pairs to obtain the same-site between-person MSE. This gives equal influence
to each person within a group even with unequal numbers of sessions.

Report both MSEs and the descriptive contrast 1 − within MSE / between MSE.
Zero means the two errors are equal. Negative values are retained.
For a combined number, average each error across eligible acquisition
groups first, then take the contrast. For uncertainty, resample eligible
people within each acquisition group with replacement, keeping their sessions
together. Count within-person terms with the resampled multiplicities and
distinct-person pairs with the product of both multiplicities. Exclude
self-pairs and redraw samples with only one distinct person. Use 10,000
resamples, NumPy PCG64 seed 3905103 and 2.5th and 97.5th percentiles.
These intervals condition on available sites and sessions. They do not
characterize uncertainty at a new site. Validate the vectorized estimator
against explicit session loops.

Only aggregate results may leave the private processing directory. Variation
can reflect acquisition duration, processing, noise or physiology. The
analysis cannot identify a biological cause, validate the raw image pipeline,
or establish prospective individual prediction.

Source and attribution: [Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[NeuroImage 2021](https://doi.org/10.1016/j.neuroimage.2021.117864),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
