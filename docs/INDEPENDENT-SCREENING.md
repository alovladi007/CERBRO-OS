# Independent screening and signed decisions

Use **Paired screening → Independent assignments** to send the same set of citations and the same numbered protocol to two reviewers without exposing their answers to one another. The existing paired ledger remains available for manual review and extraction. The new exchange runs locally. No app endpoint receives an assignment, votes, signing key or signature. Downloaded files are readable by anyone who obtains a copy.

## Before starting

Use three different browser profiles, one coordinator and one per reviewer. Each profile creates a non-exportable, origin-specific P-256 signing key in IndexedDB on the first visit. Use HTTPS or localhost. Keep the coordinator profile and its site storage until the review closes. Clearing data, switching profiles, embedding the app at a different origin or using a temporary browsing session can prevent final sign-off. The private key is never in a project backup or receipt.

Compare the coordinator and reviewer key fingerprints with their owners using an independently trusted channel. The hash of the protocol is also displayed. A valid Web Crypto ECDSA signature binds content to a key. It does not verify a person, their permissions or unseen information. One person could control several profiles. Signing time uses the local clock. This workflow provides no trusted timestamp, institutional identity proof, proof of registration or ethics approval.

## Conduct a review

1. Save a protocol with a title and research question. Check all of its sections for sensitive content. Save the eligible publications in the same project. For title and abstract screening the batch contains all saved papers. For full text it contains records currently marked included. Each batch supports 1 to 500 unique source keys and up to 4 MiB of content.
2. In **Prepare**, choose a version and stage. Abstracts are off by default. Include only content you have permission to share. The exported records include titles, journal, year, DOI and a fingerprint of each local citation key. These fingerprints are linkable and may allow someone who knows a publication identifier to recognize it. The signed protocol contains the selected textual sections, excluding linked analysis data. Full articles, existing votes, project notes and source credentials are not copied.
3. Sign and download both assignments. Keep one copy of each. Send assignment A to one reviewer and B to the other using an authorized transfer route. Verify that the two readers do not share a project that exposes earlier decisions. Reviewers must obtain any full texts through permitted access.
4. Each reader opens **Review** in their own profile, selects the original assignment and checks its fingerprint and protocol. Make one include or exclude decision per record. Every exclusion needs a reason. The additional reason for unavailable articles applies only at full-text screening. Unsaved votes live only in the current page. Export a signed return before reloading or closing the page.
5. The coordinator opens **Compare** and selects both returns at once. The app rejects mismatched assignments, duplicate slots and returns using the same key. It reports initial binary agreement and Cohen’s kappa. Two matching exclusions count as eligibility agreement even if their reasons differ. Resolve every disagreement about eligibility or exclusion reason with a documented rationale. Sign the final review using the original coordinator profile.
6. Open **Verify** in any compatible profile and select the final file. The app verifies both assignment signatures, both reviewer signatures and the coordinator’s final signature, then recomputes the agreement and decision list. Retain this file with the study. A project ledger alone cannot authenticate the original review.
7. To apply the review, the active project must still contain the signed protocol and the exact eligible papers. Applying a title and abstract batch will not overwrite earlier decisions. A full-text batch keeps the previous stage of each included paper. Editing a manually maintained ledger later does not update the signed file. Use the final file to check for subsequent changes.

Only confirmed application changes the active project. Individual votes and adjudication history remain local and enter complete workspace backups. The existing manual sync operation can include screening decisions and reasons along with citations and protocol text. Review access and sharing rights before publishing any project copy.

## Count each stage from the two signed finals

Open **Paired screening → Independent assignments → Stage counts**.
Select the unedited final exports from **Compare**. The title and
abstract file is required. Include the full-text file whenever at least
one record advanced. If no records advanced, choose the first file alone.
Both files may be selected in either order. Each can be up to 12 MiB.
Use **Check stages** in a fresh browser profile or the original project.
No application to the ledger is required.

For each stage the app verifies the coordinator and both reviewer
signatures and reconstructs the final decisions. The two stages must
have the same coordinator key and signed protocol, including its version.
They must have distinct batch IDs, and the coordinator's recorded
full-text issue time must be at or after the first close. Different
reviewers may serve at the second stage. The browser checks its own
recorded times only. It cannot authenticate device clocks or verify
review chronology independently.

Records are matched by signed reference, regardless of order. Every
advanced reference must occur exactly once in the second stage.
Title, year, journal and DOI must still agree. Abstracts are optional
at both stages and must match if both batches disclose them. Use the
original signed exports to investigate any discrepancy. The software
does not silently drop missing records or reconcile two different protocols.

- **Screened** equals first-stage exclusions plus records sought.
- **Sought** equals unavailable records plus records assessed.
- **Assessed** equals full-text exclusions after assessment plus included records.

For example, when seven records advance and two cannot be obtained,
five were assessed. If one assessed record is excluded, four remain
included. The two unavailable reports enter the initial agreement count
because both reviewers were assigned a decision. They are counted only
once in the final flow. A difference of exclusion reasons alone requires
adjudication but does not reduce agreement on eligibility.

Use **Export screening counts** after reviewing the totals. The export
contains stage counts, agreement, reason categories and scope only.
It excludes titles, citations, reviewer keys, times, notes, signature
material and hashes linking to the original packets. The displayed
fingerprints can be checked separately. Share the final records only
when permitted. Keep them to repeat verification. The aggregate is
unsigned and cannot substitute for them. It counts citation records,
which can include multiple reports of the same study. Other batches,
source searches, retrieval evidence and prior deduplication are outside
this comparison.

## Verification

Run `node --test tests/signed-review.test.mjs tests/screening-flow.test.mjs` for signature, assignment, disclosure, exclusion, conflict and ledger checks. Run `python tests/signed-review-browser.py` for a generated two-reviewer exchange, application after reload, a modified file and an independent [portable bundle](PROJECT-BUNDLE.md) replay. The tests use generated records only.

## Extraction after application

In **Paired screening**, select a saved publication to amend extraction, risk of bias or certainty notes. Applied votes, reviewer reasons and adjudication are read-only. Changing a note preserves the recorded stage, prior abstract decision and saved review history. These flags prevent accidental edits. To authenticate content, keep the original signed files and use **Verify**. A local workspace, even one with these flags, cannot establish who made a decision.

The plain ballot exchange accepts only unstaged votes. A duplicate, unknown publication, unsupported vote, conflicting entry or staged record rejects the entire import. Choosing another paper or slot, editing fields or switching projects during file reading cancels the pending import. A ballot identifies papers by local key. Check the source publications and reviewer identity independently before sharing it.

The ledger reports original decision agreement separately for abstracts, full text and unstaged votes. Each paper contributes its latest pair. The current export cannot recover an earlier abstract-stage denominator. Use the signed batch files to recheck earlier decisions. A mixed ledger has a null overall agreement. If a stage is damaged or conflicts with the screening record, the affected rows have no agreement statistic. Preserve the backup and compare the source files before interpreting the remaining groups.
