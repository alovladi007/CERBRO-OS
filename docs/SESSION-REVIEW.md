# Private repeat-scan connectivity review

Open **Repeat scans** at `#research-labs/session-review`. The question is
whether two regional connectivity estimates from the same person are
more similar than estimates from different people scanned at the same
site on the same scanner. Use an authorized study with independently
reviewed acquisition identifiers, atlas, preprocessing, physiology,
motion censoring and eligibility rules. The review begins with regional
series. It does not inspect raw images, register anatomy, estimate motion
or establish participant identity.

The [single-scan viewer](../web/app/js/views/connectome.mjs) still
supports exploring individual correlations. The separate
[published repeatability analysis](FMRI-REPEATABILITY.md) used existing
connectomes from one acquisition group. This private tool uses the same
person and pair weighting, plus a check of sensitivity to the number of
retained frames. No public cohort is imported into this workflow.

## Prepare the selection

1. Record all authorized sessions, including single visits and smaller
   acquisition groups. Select one comparable acquisition protocol.
   Use a stable pseudonym across every visit. Verify that each recording
   represents a genuinely different acquisition. Do not split one run into
   sessions. A person cannot cross site or scanner groups in this analysis.
2. Download the blank manifest header in the format guide. Use plain
   UTF-8 CSV with one row per session, no quotes, spaces, dates, comments
   or free text. The records and selected files must correspond exactly.
3. Select the manifest, choose all matching regional files and use
   **Compare scans**. Review the analysis counts and any excluded groups.
   Choose one group to inspect minimum frame counts, pair counts and
   residual degrees of freedom.
4. **Cancel or clear** ends the worker and releases the current selection.
   Changing either input invalidates earlier results. Leaving the page
   stops active work. No project record is created. **Export aggregate
   JSON** preserves only the study summary. Keep the exact sources,
   reviewed specifications and release version separately for repetition.

The CSV header must appear exactly as shown.

```text
person,session,site,scanner,file,sha256,recordingSha256,atlasSha256,processingSha256,censorSha256,trMs,physiology
```

| Field | What to supply |
| --- | --- |
| `person`, `session`, `site`, `scanner` | Lowercase letters, digits, hyphens or underscores, 1–48 characters, starting with a letter or digit. The person and session together must be unique. Each site and scanner combination defines a group. |
| `file` | Selected basename with 1–96 letters, digits, underscores or hyphens, followed by .csv or .tsv. Distinct after case folding. |
| `sha256` | SHA-256 of exact regional table bytes, including line endings. The browser verifies it. |
| `recordingSha256` | SHA-256 of the original acquisition or its reviewed acquisition inventory. Declare a distinct source per scan. |
| `atlasSha256` | SHA-256 of the common atlas definition and label order specification. Use a common definition even when approved native masks differ. |
| `processingSha256` | SHA-256 of the common acquisition and preprocessing specification, including relevant sequence, filtering, nuisance models, units and software. |
| `censorSha256` | SHA-256 of the common censoring rule including threshold definitions and initial exclusions. The resulting kept frame pattern can vary. |
| `trMs` | Common repetition time in whole milliseconds from 1 through 30,000. |
| `physiology` | One common choice. Use `none` for no physiological regression, `upstream` for already applied regression or `columns` for supplied physiological regressors. The last requires a named column beginning `confound_physio_`. The other choices exclude that prefix. |

All fingerprints use 64 lowercase hexadecimal characters. Compute them
in the approved private environment from original bytes. For example,
`sha256sum -- scan01.csv` returns the digest and private filename.
Only the regional file is opened for digest verification. Matching
other fingerprints verifies agreement of the declarations alone.
It cannot establish the truth of the supplied specifications.

### Regional series

Use 3–160 unique columns named `roi_` followed by a region label, then
0–24 unique columns beginning `confound_`, then a mandatory `keep`
column. Labels after each prefix use 1–48 letters, digits, periods,
hyphens or underscores. Names must remain distinct after case folding.
Column spelling, order and original frame count must agree across all
selected files. One possible CSV header is

```text
roi_A,roi_B,roi_C,confound_motion,confound_physio_pulse,keep
```

Each subsequent line represents one frame in acquisition order.
Every cell must be a finite decimal with magnitude at most 10¹².
Keep numerical values in censored rows. Use exactly 1 for eligible
and 0 for censored frames. Do not remove, pad, reorder, interpolate
or concatenate frames to meet a threshold. Files with invalid numbers,
blank frames or ambiguous separators stop the review.

## How observations contribute

* Review verifies every regional file hash. It stops on reused file or
  acquisition fingerprints, identical numeric regional samples even
  after formatting, nuisance or censor changes, and repeated correlation
  vectors within 10⁻¹⁰ absolute difference at every edge in a given
  analysis. The numeric check uses the original frame-major regional
  values as little-endian binary64 with signed zero normalized.
  True duplicates and coincidentally matching summaries need independent
  investigation. Different file hashes alone cannot prove independence.
* The [regional operator](../web/lib/connectivity.mjs) removes an
  intercept, original frame trend and declared nuisance columns and
  computes residual Pearson correlations for each distinct edge.
  The whole scan and each original temporal half must pass its fit
  checks. Retain at least 20 frames and 10 residual degrees of freedom
  in each half. A degenerate nuisance fit or constant residual region
  stops the review, including during frame matching.
* A site and scanner group needs at least five people with two or more
  sessions each. Smaller groups and single visits remain in coverage
  totals only. Group numbers follow lexical order of site, then scanner
  codes. If no group qualifies, only coverage is returned.
* Within each eligible person, average squared edge differences over
  every distinct pair of that person's sessions. Give each person
  equal weight. Between different people, average over every pairing
  of their scans, then give each distinct pair of people equal weight.
  This avoids giving more influence to someone with extra scans.
  The implementation uses equivalent centroid and variance identities.
* The reduction is one minus within-person MSE divided by between-person
  MSE. A negative value means greater differences within people.
  Pool by giving each eligible group equal weight in each MSE before
  taking the ratio. The between-person denominator must be positive.
* For the paired sensitivity check, find the smallest retained count
  in each original half among all eligible sessions of one group.
  If the half contains n kept frames and the target is k, select
  zero-based retained ranks `floor((j + 0.5) × n / k)` for j from 0
  through k − 1. Change eligibility only. Recheck reloaded file bytes,
  preserve original frame indices and refit the same nuisance model.
  The comparison holds counts fixed within groups. It cannot make
  gaps, motion, noise, autocorrelation or physiology identical.
* Use 2,000 bootstrap draws within eligible site and scanner groups,
  resampling whole participants with all sessions and pairing both
  analyses in every draw. Multiplicities weight the within-person
  contributions. Their products weight pairs of different original
  people. Never pair resampled copies of one person with each other.
  Redraw single-person samples. The xorshift32 sequence starts at
  420713 with rejection before reduction modulo group size.
  Process groups, people and sessions in ascending code order.
  Report linear 2.5th and 97.5th percentiles for the reductions and
  their paired difference. These intervals condition on the recorded
  groups and sessions. Few people can give unstable intervals.

## Limits, privacy and checks

The manifest is bounded to 128 KiB, with 2–128 scans of up to 8 MiB
each, 64 MiB total. Regional tables allow 5,000 frames and 16,384
characters per line. To bound computation the product of scan count,
frame count and squared combined region and nuisance column count
must be at most 160 million. Use a secure browser context or localhost.
The worker processes one scan at a time, keeping only the numerical
summaries needed for pair comparisons in memory across scans.

Neither worker responses nor exported results carry regional matrices,
measurement rows, file names, codes, hashes or session-level estimates.
The report includes aggregate coverage, group counts, repetition time,
declared physiology handling and estimates. Small counts or differences
across repeated releases can still disclose sensitive information.
Check permission before sharing an aggregate. No forecast, independent
validation, biological interpretation or clinical use follows from
the measured contrast.

The [focused tests](../tests/session-review.test.mjs) compare generated
groups with unequal session counts to explicit session pairing and verify
all 2,000 paired resamples against independent loops. They also check
incompatible settings, source reuse, modified files, missing frames,
cancellation, privacy and groups with insufficient repeats.
The [browser fixture](../tests/session-review-browser.py) uses generated
files only and exercises phone and desktop review. No human measurements
were used to validate this private tool.

```sh
node --test --test-concurrency=1 tests/session-review.test.mjs
python -B tests/session-review-browser.py
```
