# Follow-up on the failed EEG to fMRI model

This is an exploratory response to the [primary result](CONNECTOME-RESULTS.md).
We know that the fixed five-band model increased error at all four centers.
We will test whether model selection using only the training centers can
reliably recover any advantage over the mean. The primary result remains
unchanged. No additional independent cohort is available in this release.

Use only full-session Desikan, five-band imaginary coherency predicting
fMRI. Keep participant averaging, center definitions and unscaled outputs
from the [original plan](CONNECTOME-PROTOCOL.md). Hold out each acquisition
center in turn. Inside each outer fold, hold out each of the three training
centers in turn. Redo feature scaling using only the two remaining centers.
Choose the smallest mean validation MSE across these three validation
centers, with equal center weight. Candidate models in tie-breaking order
are the training-participant mean and kernel ridge penalties of 1,000, 100,
10, 1 and 0.1. Use the original feature-count normalization. Refit on all
three training centers with the chosen penalty. Keep the entire fourth
center untouched until prediction. Outcomes at the fourth center do not
enter either fit or selection.

Report the selected model, validation loss curve and outer gain by center.
Primary follow-up description is relative edge MSE reduction against the
training-participant mean, averaged as losses across the four held-out
centers before taking the ratio. Compare with the unmodified fixed model
to detect implementation drift. Report the training-only mean if selected.

Assess the stability of the entire selection procedure in 10,000 stratified
participant bootstrap replicates (NumPy generator 882). Resample participant
indices within each center with replacement once per replicate and use the
same draws across all inner and outer folds. Refit training normalization,
kernels, mean estimates and selection from scratch. Report selection counts,
median and central 95% range for the nested strategy and the fixed penalty 1.
These are sensitivity ranges across resampled participants in four observed
cohorts. They do not quantify generalization to a population of sites. Do
not pick a new winner by inspecting outer results. Keep the original
within-center permutation result as the only pairing test.

Source, credits and licensing follow the primary protocol. New calculations
on [Wirsich et al., Zenodo v1](https://doi.org/10.5281/zenodo.3905103),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See the
[original publication](https://doi.org/10.1016/j.neuroimage.2021.117864).
