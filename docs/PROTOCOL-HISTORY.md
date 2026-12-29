# Local protocol versions

Use **Study protocols → Version history** to compare the current protocol with an earlier version. Saving a draft now preserves its active template, title, numbered sections, time and optional local change note. For a draft that predates history, the first known version becomes the baseline. No missing versions or edit dates are inferred.

## Compare and restore

1. Open an existing protocol. Use **Continue editing** to save a change. An optional note can explain which field changed or why. A save after changing templates records only the fields in the selected template.
2. Select **Version history**. Choose an earlier version and inspect the differences in the title, template and each section. A blank field and a section absent from the earlier template are distinct. Open **Read selected version and fingerprint** to see all active sections.
3. For a portable text copy, select **Export selected text**. The JSON contains the protocol and the SHA-256 of the same canonical text projection used in [paired review](INDEPENDENT-SCREENING.md). It omits the local project and draft identifiers, revision notes, history, papers, linked run IDs and signatures. The protocol text itself may identify people or contain sensitive study details. Check it before sharing. The export cannot recreate a full project.
4. To reuse an earlier draft, select **Restore as new version**, then confirm the change. This creates a new sequential number and preserves every earlier version. The earlier template and words return. The current evidence snapshot and run links remain attached. No historical review, approval or signature transfers to the new draft. Check the [study plan](STUDY-PLAN.md) for changed dependencies before using it again.

A restored protocol can read identically to an older one but have a different fingerprint. The version number is part of the signed projection. Deleting the draft removes its local version history. Separate plans, exported files, older backups and previously published team copies are unaffected.

## Local retention and integrity

The complete browser workspace backup includes version history. Manual project publication includes only the current protocol and its usual attachments. A new profile that downloads a published project starts from that version. It cannot infer earlier drafts or see private revision notes. Keep a protected backup before changing profiles or clearing browser storage.

Publication captures the form as it exists when publication begins. A later edit stays local until the next upload. Only active template sections, identifiers, version, timestamps, citation titles, URLs, DOIs and selected run IDs accompany a protocol. A copy downloaded on a different device can keep or remove unresolved run links. Markdown uses the boxes currently checked and lists how many links could not be resolved. Print hides the local revision note and unchecked runs.

Earlier versions could retain inactive template fields in published projects. Current project reads and account exports filter them. This does not erase earlier database rows, previously downloaded copies or backups. Review any earlier publication before sharing it again.

Each saved entry links to the preceding digest and the project and draft IDs. The viewer checks the chain, verifies that the current draft matches its last version and rejects impossible restore targets. An already open editor cannot apply an update after the project or draft changes in memory. The workspace's storage transaction checks for writes from other tabs. A persistence failure leaves changes in memory and shows a recovery message. Export the workspace before closing that tab.

These checks help detect unintended changes within an existing copy. Someone with control of local storage can replace or remove an entire history. The application cannot authenticate an editor, prove the clock is correct or recover a missing history. Retain a separately witnessed, signed version when independent proof is required.

Run `node --test tests/protocol-history.test.mjs` for text projection, backup, publication, version changes and stale-edit checks. The [browser test](../tests/protocol-history-browser.py) exercises keyboard navigation, template changes, SHA-256 comparison in Python, cancellation, restoration, reload and deletion on disposable projects.
