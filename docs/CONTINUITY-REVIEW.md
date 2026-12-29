# Neurocritical care research · recording continuity

Open `/app/#research-labs/continuity-review` to review already annotated
windows from held-out people at held-out sites. The workflow assesses
signal availability and compares a prespecified low-amplitude rule with
independent annotations. It does not interpret an EEG, diagnose a condition,
monitor patients or recommend treatment. No patient cohort, reference
threshold, model performance or clinical validation accompanies this tool.

## Freeze the protocol before review

Use only authorized, de-identified summaries. Establish a common channel
selection and reference, physical units, calibration, filtering, artifact
rules, non-overlapping window grid, handling of incomplete trailing windows
and missing-data policy. Pick the peak-to-peak criterion and time scale
without examining held-out sites. Define a review manual for the same
windows. Obtain independent labels from reviewers blinded to the computed
classifications. Document disagreement and any adjudication separately.

Keep every recording for a person in one partition. Declare all development
sites and participants used to set the quality rules or operating criterion.
Resolve cross-site transfers and repeated people before export. The importer
rejects a person shared between partitions, development sites reappearing in
evaluation, and people assigned to multiple evaluation sites. Stable coding
must originate in the governed source system. The app cannot authenticate
assignments, adjudication, blinding or permission.

## Local file format

Use one UTF-8 JSON object up to 8 MiB with exactly the following fields.

| Field | Value |
|---|---|
| schema | `cerbro-continuity-input-v1` |
| sourceSha256 | SHA-256 of the independently maintained source manifest |
| protocolSha256 | SHA-256 of the frozen analysis procedure |
| annotationSha256 | SHA-256 of the independent annotation release |
| blindedIndependentReview | Boolean true if the blinded review occurred |
| thresholdUv | Positive peak-to-peak criterion in microvolts, chosen by the operator |
| windowSeconds | Fixed window duration from 0.001 to 3,600 seconds, in whole milliseconds |
| development | One object with `person` and `site` per development participant |
| recordings | One object per evaluation recording with `key`, `person`, `site`, `expectedWindows` and `windows` |

The three supplied digests must be distinct, lowercase and 64 hexadecimal
characters each. They identify evidence retained by the operator. The
browser does not receive those external files and cannot verify the
digests. Both arrays must contain 1 to 25,000 entries. Use pseudonymous
codes of 1 to 64 ASCII letters, digits, dashes or underscores. Comparisons
ignore case. Each recording key must be unique. Omit names, dates, clinical
notes and waveform data.

The `windows` array holds exactly `expectedWindows` positive-count,
chronologically ordered pairs. Include unavailable and unrated time. The
combined review can contain at most 250,000 windows.

| Pair element | Permitted values |
|---|---|
| First · operator measurement | A finite nonnegative peak-to-peak value in microvolts, null for an acquisition gap, or `"artifact"` for rejection |
| Second · independent label | `"low"` for below the criterion, `"above"` for at or above, `"missing"` for unavailable signal, or null for no rating |

A measured zero is a numeric observation. Confirm its validity using the
frozen quality rules before import. A gap must be explicit. The file can
be checked for length and valid values, but the app cannot detect a
mislabeled epoch, an omitted recording or a timing shift that preserves
the expected count.

## Denominators and continuity

Let $N$ denote all planned windows at a site, $A$ the available measurements,
$L$ the available measurements strictly below the operator's criterion and
$D$ the fixed window duration. Observed time is $AD$. Acquisition gaps and
rejections are reported separately. Observed coverage is $A/N$.

- Observed low-amplitude burden is $L/A$. The extreme all-window fractions
  are $L/N$ and $(L+N-A)/N$. These brackets show the impact of missing
  signal. They contain no statistical uncertainty estimate.
- Observed runs are maximal uninterrupted spans with measurements. Missing
  runs contain gaps or rejected windows. Low runs contain uninterrupted
  below-criterion measurements. Each file boundary stops every run.
  Mean duration is the summed time in that state divided by its run count.
  File boundaries and artifacts can shorten these descriptive runs.
- Availability disagreement uses every independently rated window, including
  explicit missing labels. A measured value when the reviewer marked
  missing and unavailable signal when the reviewer could assign a class
  count as different kinds of disagreement.
- Burden agreement requires a usable measurement and a low or upper
  reference label. Missing and unrated windows are excluded from the binary
  comparison. The tool reports reviewer-low windows without a measurement
  separately. Paired coverage divides jointly usable window count by $N$.
- The paired signed difference is measured low fraction minus reviewer low
  fraction, using the same paired windows. The participant error is the
  absolute difference over all paired windows of one person across their
  recordings. The site average gives each person with paired data equal
  weight. A zero signed difference can coexist with many classification
  disagreements.
- Continuation uses adjacent windows within the same recording with both
  sources usable at both ends. For each source, count pairs whose first
  window is low. Among those, report the fraction whose second window
  remains low. The two denominators can differ. Unrated windows break paired
  transitions while leaving a valid observed signal run intact.

All rates with zero denominator are undefined. Do not treat overlapping
comparisons or windows from the same person as independent observations.
Coverage and case mix may differ across sites. The summaries support a
descriptive audit only.

## Privacy and verification

Site numbers use sorted pseudonyms after withholding sites with fewer than
five people. Each analysis of burden, annotation availability, paired
agreement or continuation requires at least five contributing people in
that site. The aggregate export includes no participant, recording or site
keys and no individual intervals or cross-site totals. It includes the
declared digests. It is disabled if no site is releasable. Small error
counts, overlapping groups and digests can still be sensitive. Review
disclosure risk before sharing. Local review does not use project storage
or sync. Clearing the view removes the displayed results.

Run `node --test tests/continuity-review.test.mjs`. Generated test windows
cover all 256 two-window combinations of four measurement states and four
rating states. Separate tests cover gaps, split leakage, file boundaries,
participant weighting and site suppression. No real patient data is used
by the tests.
