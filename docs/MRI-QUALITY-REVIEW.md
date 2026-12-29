# Private MRI quality review

Use this workflow to connect a predeclared local MRI acquisition with the measured number of retained frames. The operator replays [landmark realignment](FMRI-REALIGNMENT.md) and [slice timing](FMRI-SLICE-TIMING.md) on the original private inputs. The browser reviews the resulting small record. It never needs access to an image, private anchor, full report, identifier or registration coordinate.

Only generated NIfTI volumes have been used to test this complete workflow. The water phantom checks part of the timing method separately. No human dataset or research site has qualified this workflow. Use only approved inputs in an authorized local environment. No approval is inferred from file validation.

## Prepare the source

First retain the independent source review and prepare the [motion protocol](FMRI-REALIGNMENT.md). The review's SHA-256 must match the value recorded by the reviewer in both motion and timing protocols. The source review can be a PDF, JSON or text document up to 4 MiB. The verifier checks the document digest and the scope, dates and flags declared by the protocols. A separate operator must check content, identity, permissions and the actual review decision.

Keep the reviewed input files together in an owned private directory outside Git. Set `CASE` to its absolute canonical path. Set `LOCAL` to a separate private directory for the two small records. Set `MOTION_SHA` to the independently recorded digest of the first protocol. The example names below are basenames in the case directory. Use a new output location on every attempt.

```bash
set -euo pipefail
set -C
umask 077
python -I -B scripts/fmri_receipt.py bind "$CASE" anchor.json motion-plan.json "$MOTION_SHA" review.pdf sidecar.json > "$LOCAL/source.json"
```

This verifies the plan and the underlying T1, BOLD, atlas, source review and sidecar bytes. It creates an exclusive, owner-only anchor. The anchor holds a fresh secret, input names, hashes and software fingerprints. Keep it with the source and never import it into a browser. Back it up under the same private data policy as the scans. Rebinding creates a different record even for identical inputs. Recover an existing source receipt by running `python -I -B scripts/fmri_receipt.py source "$CASE" anchor.json` in the same environment.

In **Overview → Study plans**, choose **Private MRI** and load only the small source receipt. Select a saved, numbered protocol and freeze it before analysis. The commitment covers the reviewed motion inputs and timing sidecar. It does not commit to the subsequent timing policy or prove that the protocol was written before data inspection. Record that policy and the independent approval history separately.

## Reproduce both analyses

Run the two linked processing stages in the private directory. Use the same reviewed software and computational environment. Keep the motion report under the basename in the timing plan. Set `TIMING_SHA` and `REPORT_SHA` from the recorded timing protocol and the exact corrected result. Retain source files and both reports unchanged.

```bash
python -I -B scripts/fmri_receipt.py verify "$CASE" anchor.json timing-plan.json "$TIMING_SHA" corrected.json "$REPORT_SHA" > "$LOCAL/quality.json"
```

The verifier takes an exclusive cooperative directory lock. It checks every link, the independent-review fingerprint, the original frame indices, censoring totals, registered region support, alignment error limits, matrix size and remaining degrees of freedom. It invokes both existing operators and compares their output bytes exactly. The replay creates private temporary reports in the case directory. An abrupt stop may leave a private file beginning with `.recheck-`. Retain it for investigation. No report is overwritten. A different software version, input change, expired attestation or numerical drift can stop replay. Resolve discrepancies before any export.

## Review and link

Open **Research laboratories → Multimodal brain research → Review MRI quality** and select the quality receipt. The table separates the original exclusions, guard frames, run boundaries and interpolation support. Adjacent pairs exclude gaps. The browser enforces the expected fields, reconciles counts and checks a summary checksum. It cannot verify a private anchor or authenticate the operator. Compare the verification record with an independent execution in the original private environment.

Choose **Save quality run**, then link to the matching source in **Study plans**. A record from another acquisition cannot be assigned to this plan. The local workspace and backups contain the commitments, counts and summary checksum. They may be sensitive. Project sync omits run history and study plans. Protocol drafts can sync. Do not include identifiable details in them. Only the two small receipts should leave the case directory, and only within the approved local environment.

## Verification boundary

The integration test uses generated NIfTI data and real motion and timing code. It also exercises changed or expired reviews, input substitution, changed numeric results, anchor replacement, mismatched regions and inconsistent frame counts. Browser tests exercise receipt validation, clearing a stale result and project persistence. They cannot validate registration in actual people or demonstrate clinical safety.
