# Can a fixed review budget find more disagreements with sleep ratings?

## Fixed question

On each previously studied Sleep Telemetry night, select one tenth of the usable 30-second epochs for review without seeing the reference stages. How much of the combined EEG and EOG model's disagreement with technician ratings falls in that selection, relative to the expected coverage from a uniform sample of the same size?

This is a secondary analysis. The [overall transfer](SLEEP-TELEMETRY-PLAN.md), [stage changes](SLEEP-TRANSITIONS-RESULTS.md) and [stage-matched errors](SLEEP-STAGE-MIX-RESULTS.md) have been seen. Commit this specification before calculating any new review selections or their yields. Do not change the classifier, tune the budget or select a rule after observing the new results. A disagreement does not establish a technician error. A selected epoch has not been read by another human.

## Inputs and integrity

Use the authorized local copies of B. Kemp (2013), [Sleep-EDF Database Expanded 1.0.0](https://physionet.org/content/sleep-edfx/1.0.0/), PhysioNet, DOI 10.13026/C2X676, ODC Attribution 1.0. No raw or per-person files leave the private workspace. No new acquisition, new participants, treatment contrast or clinical recommendation.

Repeat the [stage-mix replay checks](SLEEP-STAGE-MIX-PLAN.md) unchanged. Verify the existing source code, index and feature hashes. Use all 408,916 retained training epochs from 153 Cassette nights in 78 people. Evaluate separately on the same 22 Telemetry participants with two nights each. Recording digests alone cannot establish person identity across studies. Require 45,446 complete windows, 430 trailing seconds and 39,835 retained windows, and reproduce the published exclusions, all four confusion matrices, paired stage counts and ordered transition tables. Keep the original calibration audit and distinct night boundaries. A missing, movement, unknown or amplitude-excluded epoch cannot be reviewed and cannot bridge two retained epochs. Report the fraction reviewed only over retained epochs. The resulting evaluation population depends on the reference exclusions.

## Selections

For each night with N retained epochs choose exactly floor(N/10) epochs for each of two fixed rules. Require at least one selection per night. Neither rule may inspect the reference stage, correctness, recorded stage transitions, person identity or condition. Both are retrospective rankings within a complete recording.

1. **Small margin** is primary. Compute the largest minus second largest of the five class scores of the frozen combined model. Sort from smallest to largest. Resolve exact ties by earlier position in the recording. Raw linear scores are not calibrated probabilities.
2. **Model disagreement first** is a secondary comparator. Put epochs where EEG-only and combined predicted stages differ first. Within each group use the same margin and tie rule. A larger review queue cannot be allocated to one night by borrowing from the other.
3. **Uniform expectation** uses the exact per-epoch probability floor(N/10) divided by N. Multiply it by the number of reference disagreements in that night for the expected number found. No random ranking or post hoc seed choice.

Check both solvers' score agreement and stage predictions as in the original model. Require both solvers to select the same epochs with both rules. Independently reconstruct the ranking by scalar sorting and the selected counts by a second traversal. Any discrepancy prevents a report. Compute reference correctness and transition strata only after freezing the selections.

## Estimation

For each participant combine both nights. Divide errors selected by total errors for each rule and for the uniform expectation. Require nonzero total errors for every participant. The primary estimand is the equal-person mean difference in this fraction between small margin and uniform expectation. Secondary comparisons are disagreement-first minus uniform and disagreement-first minus small margin. Report the mean fraction of selected epochs that disagree with the reference, using the same participant weighting, and the number of participants whose coverage improved, worsened or tied. Compute ties against exact expected fractions.

Resample 22 people with replacement 10,000 times using NumPy default_rng seed 821, retaining both nights and all rules. Use the 2.5th and 97.5th percentiles of the mean paired contrasts. Verify all replicates independently with participant multiplicities. Intervals are descriptive and conditional on this cohort, recording selection and fixed model. A lower endpoint above zero supports increased coverage here. It cannot demonstrate time saved, accuracy after human review or external clinical utility.

Also report pooled counts of eligible and reviewed epochs, all disagreements, disagreements found and missed, and selections common to both ranking rules. Partition the same counts by current reference stage and separately by changed, stable or no usable predecessor. These partitions describe the chosen review workload. Do not fit stage-specific rules. Require complete accounting of all 39,835 epochs and reconciliation of each partition with the primary counts. Repeat the analysis from private inputs in a second process and require identical group output. Publish aggregates only.
