# Study plans and local review

The [version history](PROTOCOL-HISTORY.md) in Study protocols uses the same text fingerprint as this planner. Restoring prior wording creates a new version. Review existing links after a restore. Signed records and historical study plans stay on their original version.

Use **Project home → Study plans** (`#overview/plan`) to keep an analysis question, a public source or blinded MRI record and a saved result together. Every plan belongs to the active project. Local checks document your work and confer no independent review, signature or approval.

## Return to unfinished work

When a project has saved plans, **Project review → Study queue** checks their histories, linked runs and dependencies. It groups plans by current status. History problems and changed records appear first. Choose a group to open its filtered queue with keyboard focus on the filter. A saved action returns the view to the updated item in the full queue, so a status change cannot hide it after reload.

Each group shows the number of plans. For an open public study, the first plan supplies the protocol version, source and release when available. A private MRI item gets generic labels in this summary. An invalid history contributes only its status. No note, protocol ID, source commitment or run ID enters a navigation link. Links carry a status alone, so they select that group in whichever project is active. The full project backup still contains local plans and notes. Sleep review assignments and study plans have separate counts.

## Start a plan

1. Save a protocol in the project. Give it a title, a research question and a numbered version.
2. Open **Plan an analysis**. Select a public study and the saved protocol. Check the credited release, units, counts, source notes and full protocol preview. The protocol ID distinguishes drafts with similar titles. Record the intended analysis in up to 500 characters.
3. Choose **Freeze plan**. The new item appears under **Pending analysis**. Its frozen source and protocol remain available even if the underlying entries later change.
4. Run the analysis and save its result in the same project. For example, choose Sleep Telemetry and save a full-recording review in **Review sleep results**. Return to Study plans. Use **Refresh checks** to reload saved records if needed. Refreshing discards unfinished form entries.
5. Select the plan and saved run. Check the method, time, run ID and fingerprints against the run history. Confirm that the run belongs to this source and protocol only after checking that relationship yourself. **Verify and link run** checks the saved record and moves the item to **Pending review**. The app cannot establish that the analysis used this source or followed this protocol.

**Find public comparisons** appears on pending plans. For [these calculations](PUBLIC-COMPARISON.md) the app also checks the primary inventory source and reconstructs the calculation from the installed study before assignment and on subsequent review. The protocol relationship still requires your assessment.

A run may predate the plan. Freezing a plan supplies no evidence of prospective registration. A linked run cannot be exchanged. To correct an assignment or use a new protocol version, withdraw the earlier item and create a new plan.

## Match sleep reviews to the evaluated cohort

Choose the cohort that supplied the **rated nights**. Sleep Cassette and Sleep Telemetry share the Sleep-EDF Expanded 1.0.0 DOI. A model trained on Cassette and evaluated on Telemetry belongs to a Telemetry plan. Selecting Cassette for that review blocks linking, even if you check the confirmation box.

At assignment and on reopening the plan, the app reconstructs the review from its 25 published counts. It checks the saved settings, release, summary, aggregate digest and input, summary and full-output fingerprints. This covers 80 combinations of two cohorts, two window definitions, four models and five reference stages. It neither retrains a model nor verifies the original recordings. You still need to assess whether the settings answer the frozen question.

An older plan linked to the wrong cohort stays readable after workspace restore. **Records changed** blocks assessment. Inspect the source and linked run, then withdraw the plan and freeze a replacement if appropriate. The app never reassigns the run automatically.

### Read local assignments on Project home

The overview loads the sleep checks only when the project contains saved sleep reviews. It counts distinct verified review digests, separately from study plans. Newest saved decisions come first. **Awaiting review** and **Needs investigation** count as open. A later checked decision closes that review. Queuing it again reopens it. Different settings keep separate decisions.

Duplicate run IDs, changed records and unsupported versions appear in a separate count of unverified **records**. They cannot close an assignment. If a damaged first match obscures an older valid review or verified timestamps contradict the latest position, **Needs verification** keeps the assignment open and links to run history. Ties use saved order. A fresh valid result can restore the review link while earlier unverified records remain visible in the count. Records without a verified match contribute only to the warning. Check run history even when the open count is zero.

These are local decisions. The app cannot authenticate a reviewer, establish independence or detect every change to device time or history.

## Bind a private MRI source

Choose **Private MRI** under **Study source**. Select only the small source receipt created by the [local MRI verifier](MRI-QUALITY-REVIEW.md). The plan stores an opaque commitment instead of an inventory entry. The private binding file and images must remain outside the browser. After processing, use **MRI quality review** to inspect and save the summary, then link it to this plan. A different source, a changed receipt, a public calculation or an unrelated analysis cannot satisfy the link. The underlying files and the operator's permission require a separate check. Local backups contain the commitment and any saved quality counts.

## Review a result

| Queue state | What you can do |
| --- | --- |
| Pending analysis | Choose a saved run and confirm its relevance. |
| Pending review | Record the next step with **Request follow-up**, or **Mark checked locally** with an optional note. |
| Follow-up needed | Address the recorded next step, then mark the item checked locally. |
| Checked locally | Reopen a question by requesting follow-up. |
| Records changed | Compare the frozen and current records. Restore the exact originals from a trusted backup if appropriate, or withdraw the plan. |
| History problem | Keep the original for comparison with a known backup. Editing this item is disabled. |
| Withdrawn | Inspect the preserved record and reason. Withdrawal is final. |

**Open items** includes changed or damaged records. Follow-up and withdrawal require a reason. Notes have a 1,000-character limit. Withdrawing an intact plan preserves its history and leaves the source, protocol and saved run untouched.

## What the checks cover

- The plan takes a snapshot from the bundled public study inventory. It records the inventory ID and schema, title, cohort, scope, credit, license, DOI or URL, release if known, counts by unit, notes, related links and metadata-only flag. Releases come from explicit version fields, versioned DANDI or OpenNeuro DOIs, or named Borealis or Zenodo versions in credit text. **Inventory snapshot · release unspecified** means the catalogue has no verified version label. The SHA-256 fingerprint covers the description. It cannot authenticate raw recordings or grant data access.
- The protocol uses the same `protocolOf(draft, fieldsFor(draft))` projection and canonical digest as signed reviews. The plan holds the draft ID and freezes its title, version, template and ordered section labels and contents. Unrelated evidence and run attachments stay outside the protocol digest.
- Eligible saved analyses have unique IDs and current provenance metadata. Assignment rechecks the saved result summary and any retained input using the run's original UTF-8 JSON encoding. The plan records the tool, time, method version, run ID, fingerprints, input retention status and a digest of the complete saved record. The queue stores no copy of the result or raw input. A full-output fingerprint, when available, is carried forward. Omitted inputs and unsaved outputs cannot be rechecked.
- Reopening the queue verifies the frozen snapshot, chained history and linked records. Source changes, revised or missing drafts, missing or ambiguous runs and result mismatches block further assessment. No similar title, newer version or matching result substitutes for an original record. The app rechecks the active project and selected records before saving a change. If the project changed, refresh the queue.
- Timestamps use the local device clock. Digest comparisons can reveal drift and damaged records. Someone with write access could rebuild the history or remove a plan. The queue has no independent time, identity or completeness guarantee.

## Privacy and recovery

Keep identifying and sensitive information out of protocols, plans and notes. Project sync excludes `studyPlans` and saved runs. Ordinary protocol drafts can still sync. A full workspace backup includes the queue, notes, frozen protocol text and saved runs. Protect that backup accordingly. If the app reports a memory-only change or recovery mode, export a full backup before closing the page. Restoring a workspace can replace other changes, so save the current workspace first.

## Verification

From the repository root, run the Node checks. The separate browser scripts require Python Playwright and Chromium. Set `CHROMIUM_BIN` when using a system browser. They serve the application on loopback, block external requests and exercise the workflow at 390 and 1,440 pixels, including backup restoration, switching projects, cross-cohort assignment, lazy loading and damaged records.

```sh
node --test --test-concurrency=1 tests/study-plan.test.mjs tests/study-inventory.test.mjs tests/signed-review.test.mjs tests/sleep-plan-checks.test.mjs
python tests/study-plan-browser.py
python tests/sleep-plan-checks-browser.py
```
