# GigaDB amplitude correction before transfer scoring

The [initial plan](CHO-TRANSFER-PROTOCOL.md) did not specify the conversion
from file values to microvolts. The first attempt treated one stored unit as
one microvolt. Of 10,520 trials, the union of authors' flags removed 775.
The local amplitude screen then removed 9,737 of the remaining 9,745 trials.
No participant met the threshold. Processing stopped before any target
predictions. The median pre-cue peak-to-peak span at the left local contrast
was 628.625 stored units before exclusions.

The [supplementary dataset comparison, page 2](https://www.frontiersin.org/api/v4/articles/1134869/file/Data_Sheet_1.pdf/1134869_supplementary-materials_datasheets_1_pdf)
explicitly reports a gain of 32 in Cho et al. (2017). Apply the conversion
of stored EEG amplitudes to microvolts by dividing by 32 before using
the unchanged [1, 300] microvolt local screen. Leave muscle channels in
native units, as their log variances are standardized on training people.
Do not infer an absolute EMG scale. A constant gain cancels in the normalized
EEG features apart from numerical floors. The consequential effect is trial
selection. Treat this as an amended analysis with a secondary-source gain
assumption, not as independent hardware calibration.

Before any model evaluation, add a sensitivity analysis using only the authors'
flags and the same participant eligibility threshold. Keep the original local
and spatial classifiers, pre-cue controls, and sample definitions otherwise
unchanged. No gain is chosen by prediction performance. Use the corrected
cohort for the prespecified resampling and encoder comparisons.
