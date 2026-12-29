# Reproducing an analysis of a local table

Open **Analysis lab → Saved analyses**. Use an authorized, pseudonymous UTF-8 CSV or tab-separated file with a header and one independent person per row. Keep the original file outside the app. The app holds a copy in a temporary worker until you clear the table or leave this panel.

1. Choose the person code, X, Y, method and missing-data rule. The person code is required even for rows with missing measurements. Repeated codes are refused after trimming and case folding. Valid codes cannot guarantee that different codes belong to independent people.
2. Freeze the settings. To document a decision before viewing a result, export the recipe and retain a dated copy with a reviewer. The browser cannot prove when an analysis was chosen.
3. Calculate and examine the counts. Save to local run history or export the report. Workspace exports include saved runs. The ordinary project synchronization flow excludes the run history.
4. A second analyst opens the same release, supplies an independently held copy of the original CSV and selects the original JSON. A recipe generates a result. A report must also match the recomputed counts and estimates. A past run in this project can be replayed from the same panel.
5. When the check fails, confirm that the original bytes, row order, encoding, file delimiter and analysis release agree. Do not resave a report in a JSON editor. Small numerical differences between math libraries or browser releases can require investigation. A match checks this computation, without authenticating the sender or establishing permission to share the source.

## What is being estimated

| Method | Point estimate | 95% interval |
| --- | --- | --- |
| Paired difference | Mean of within-person Y minus X | Student t for the differences |
| Welch comparison | Mean Y in group 1 minus mean Y in group 0 | Separate variances with Welch degrees of freedom |
| Pearson correlation | Linear correlation of X and Y | Fisher transformation |
| Simple regression | Change in Y per unit X with a fitted intercept | Ordinary least squares with a Student t interval |

The p values are two-sided against zero. The analysis does not adjust for multiple comparisons. Verify the design, relevant distributional assumptions, outliers, independence of people, group coding, linearity and residual assumptions. A minimum of five people for a statistic or for each Welch group is a software safeguard. Small samples can yield unreliable estimates and disclose sensitive information even when that safeguard is met.

Empty selected measurements, NA, N/A, null or a dot count as missing. A missing value stops calculation by default. The complete-row option counts missing X, missing Y and the intersection and excludes their union. It never imputes. Exclusions can bias the result. Non-numeric or non-finite measurements stop either mode. The Welch group code is exactly 0 or 1. Estimates are stored at 12 significant digits.

The table limit is 4 MiB, 50,000 data rows, 100 columns and 750,000 cells including the header. Exports carry versioned settings, column positions, shape and the SHA-256 fingerprint of the source bytes. The report adds aggregate findings and a report digest. Neither contains source filenames, headers, person codes or raw measurement vectors. A fingerprint can link separate copies. Review all counts, estimates and hashes under the applicable sharing terms before transferring them.

## Checks

Run `node --test tests/table-replay.test.mjs` and `python tests/table-replay-browser.py` in the test environment. The tests use generated numeric fixtures and independent SciPy reference values. They check incomplete and malformed input, missing-data overlap, unstable fits, source and report alterations, history reload, profile isolation and absence of source fields in exports. They do not test clinical outcomes.
