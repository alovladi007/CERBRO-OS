# Portable project reproducibility bundle

Open **Library → Reproducibility bundle** at `#library/bundle`. The page
prepares a small, explicitly selected study snapshot. It also checks a file
in a second browser profile with no local papers, runs or project data.
Both operations work locally once this release is available offline.

## Prepare a snapshot

1. Save a protocol with a public title and research question. Finish the
   methods and reproducibility sections appropriate to the study. An empty
   section remains absent. Check the version after editing a protocol.
2. Select the draft explicitly. The snapshot includes its populated
   template fields, including governance if present. It omits draft IDs,
   modified dates, linked runs and automatically attached evidence.
3. Select 1–32 saved citations or supply a DOI. Only the title, four-digit
   year, DOI and PMID can travel. A DOI can also stand alone. Neither
   citation selection nor the protocol's population description decides
   study eligibility. No screening records are read.
4. Select 1–8 supported calculations. The builder reruns each recipe and
   checks the stored input, summary and available full-result fingerprints.
   If a run differs or predates supported provenance, repeat the calculation
   in the installed release. Report this in the edits field.
5. Describe limitations, failures, edits or deviations, exclusions with
   aggregate reasons, and review instructions. Explicitly state “None” for
   a category only when accurate. These declarations are author supplied.
   Automatic reconstruction of a complete audit trail is impossible from
   the current workspace.
6. Choose **Recalculate and preview**. Review the exact JSON, including
   author text, sources, recipes and citations. Check the disclosure box
   to enable export. Changing the selection or declarations clears consent.
   Only the previewed string goes into `cerebro-project-bundle.json`.
   Leave the file unchanged and send its SHA-256 separately through a
   trusted channel if a reviewer needs an independent comparison.

Selections, declarations and imported files stay in this page. They are
discarded on navigation. Export and verification neither update the project
nor call a sync service. Retain the exported file to preserve the frozen
snapshot. The original draft remains editable. There is no claim that a
protocol preceded a run, that an author is authenticated, or that every
result was included.

## Supported run evidence

The allowlist covers runs created using `cerebro-provenance-v2` with the
exact method versions below. Every outgoing result is reconstructed from
the installed method. The app checks both the stored fingerprints and the
actual local objects before accepting a run. A copied fingerprint on a
different record will fail these checks.

| Calculation | Evidence carried | What replay tests |
| --- | --- | --- |
| [Published comparisons](PUBLIC-COMPARISON.md), `public-counts-1` | Named release, source terms and fingerprint, two measurements, condition, calculation and limits | Digest and arithmetic from the installed aggregate. No raw recording or model fit is reproduced. |
| Queued sleep review, `cerebro-sleep-review-v1` | Sleep-EDF Expanded 1.0.0 study and scope, acquisition and exclusion counts, source digests, published protocol, attribution, license, matrix, settings and summary | All 25 public cells and metrics derived from them against the installed release. Individual nights, fitted models, participant uncertainty and reviewer decisions stay outside the check. |
| Synthetic research exercise, `synthetic-research-pilots-v1` | Lab, challenge, generator version and computed metrics | Deterministic generated experiment. The series contributes to the full-result fingerprint but is omitted. No recorded participant data or performance claim. |
| Power and sample size, `sample-size-power-v1` | Design and numeric planning assumptions, method version and calculation | Recalculation for paired, one-sample, two-sample, two-proportion, correlation, survival and detectable-effect designs. These are planning assumptions without an observed dataset. |

The bundle supports the browser's power and alpha choices, attrition through
79% and bounded numeric inputs. The additional numerical guards require
nonzero correlation magnitude of at least .01, absolute proportion difference
or hazard-ratio distance from 1 of at least .0001, and hazard ratio at most
19.99. The exact saved recipe must be reproducible. Duplicate selections of
the same calculation are refused.

The builder excludes other analysis types, local files, workspace and
project metadata, input rows, participant-level outputs, arbitrary result
objects, model cards, abstracts, URLs, searches, notes, identifiers from
local records, screening and review decisions, settings and access tokens.
It never copies a general-purpose run payload. Power settings and study
text can themselves be sensitive. Only use material you may disclose.

Text checks reject common credentials, emails, markup, pasted rows,
locations and obvious identifiers. They can reject valid scientific text
and miss identifying information. They cannot de-identify a document or
establish permission. Review all text yourself. If a protocol includes
private details, prepare a separate public draft and declare any edits.
There is no participant eligibility assessment, clinical validation or
substitute for appropriate authorization.

## Independent offline review

In a separate browser profile, make the same release available offline,
disconnect, then open `#library/bundle`. Optionally paste the 64-character
lowercase digest received separately **before** choosing the file. Inspect
the verification status and recalculated results. Expand the full file to
inspect the frozen fields, public settings, versioned sources and
fingerprints. Compare the declarations, citations and stated exclusions
with authorized originals. A passing replay checks only the selected
calculations with the installed implementation. It cannot detect a shared
software error. Floating-point differences across runtimes may cause exact
comparisons to fail. Investigate any disagreement before using the file.

A local checkout with modern Node and Web Crypto can perform the same
check without running a browser or server. Set `BUNDLE_SHA256` to the
independently supplied value when available.

```sh
node --input-type=module - ./cerebro-project-bundle.json <<'JS'
import { readFileSync, statSync } from 'node:fs';
import { verifyProjectBundle, MAX_BUNDLE_BYTES } from './web/lib/project-bundle.mjs';
const path = process.argv[2];
const info = statSync(path);
if (!info.isFile() || info.size > MAX_BUNDLE_BYTES) throw Error('Invalid file.');
const checked = await verifyProjectBundle(readFileSync(path), process.env.BUNDLE_SHA256 || '');
console.log(checked.sha256, checked.payload.runs.length, 'calculations reproduced');
JS
node --test tests/project-bundle.test.mjs
```

## File contract

The `cerebro-project-bundle-v1` envelope contains exactly `schema`,
`payload` and `sha256`. The payload has one protocol, its separate
`protocolSha256`, citations, study declarations, selected runs, verification
steps and limitations. Protocol `version` follows the editor's initial
version 1 when an older draft omits it. The title and question are
required. Public prose is trimmed and normalized to NFC and LF.

- For the protocol and envelope digests, recursively sort object keys by
  JavaScript's default code-unit order. Preserve array order. Serialize
  compactly with `JSON.stringify` and hash UTF-8 bytes with SHA-256.
  The envelope covers `{schema,payload}`, including the protocol digest.
  The outer hash is excluded. This value differs from a hash of the
  formatted file bytes.
- Existing run fingerprints preserve `createRun`'s exact JSON property
  order. The verifier constructs that order from each supported recipe.
- The wire representation uses sorted keys, two-space indentation and one
  final LF. Maximum size is 128 KiB, depth 16 and 8,000 values. Unknown
  fields, noncanonical formatting, duplicate keys, invalid UTF-8, mismatched
  methods and unrecognized recipes are rejected. No URL in a file is opened.
- A changed file can be repackaged with new hashes. Replaying against local
  methods still catches altered results for a given recipe. Replaced
  declarations or a different valid calculation require an independently
  obtained digest or original records to detect.

See [signed calculation review](BUNDLE-ASSESSMENT.md) to record and compare judgments after reproducing a bundle.
