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

## Local replay

The published protocol is commit `0cf7e07666a9e7b8609e6ad792002475112ca656`.
Use an approved private directory outside the checkout. Download only the
full-duration archives and atlas labels for this analysis. Omit `--full-only`
if the original study's duration controls also need the shorter recordings.

```sh
python scripts/connectome_resume.py "$PRIVATE_CONNECTOMES" --full-only --ranges
OPENBLAS_NUM_THREADS=1 python scripts/fmri_repeatability.py "$PRIVATE_CONNECTOMES" desikan
OPENBLAS_NUM_THREADS=1 python scripts/fmri_repeatability.py "$PRIVATE_CONNECTOMES" destrieux
OPENBLAS_NUM_THREADS=1 python -m unittest discover -s tests -p 'test_fmri_repeatability.py' -v
```

The optional range mode uses at most three concurrent requests for intervals
of up to one MiB, enforces the exact partial response offsets, identity
encoding and byte counts, and verifies the assembled archive against the
unchanged project SHA-256. A dropped connection or transient 502, 503 or
504 response permits up to two retries. Incomplete downloads are never
published as complete archives. Finished intervals persist in a private directory
named for the expected archive digest until the whole archive verifies.
Their bytes remain untrusted until that check passes. The retries use Zenodo's
record API and file endpoints for the same release. Successfully acquired
archives survive a restart. The default path still uses direct downloads.

The analysis keeps every session available until it calculates per-person
and pairwise errors. The original cross-center study retains its default
within-person averages. The tests explicitly enumerate each of the session
and distinct-person pairs in an unequal-length generated series and compare
all 51 point or resampled estimates against the vectorized method.
