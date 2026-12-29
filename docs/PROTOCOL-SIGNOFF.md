# Independent protocol sign-off

Use **Study protocols → Protocol sign-off** to request a review of one numbered protocol without exchanging project data or a batch of citations. This is a local file workflow. Each person uses a separate browser profile on HTTPS or localhost. No application service receives the request or sends a message. Anyone who obtains either JSON file can read its contents.

## Exchange

1. The author and the intended reviewer each open **Show my fingerprint**. Compare the two 64-character fingerprints through an independently trusted channel. Record them separately from the files. Keep each browser profile and site storage. Replacing the profile can change its signing key. Two distinct keys alone cannot establish two distinct people.
2. The author saves a protocol with a title and research question. Select **Request review** on the draft. Check the numbered title, template, all sections and the text fingerprint. Enter the intended reviewer's confirmed fingerprint. Select **Sign and save request** and keep the resulting file. Send a copy through a permitted channel.
3. The reviewer selects **Review a request**, opens the file and reads the signed text. Confirm the author's fingerprint independently and enter it. Choose endorsement, requested revisions or declined endorsement. State a reason. **Sign and save decision** checks that the current profile is the requested reviewer. Return the saved file to the author. It contains both signed records. A canceled export sends nothing.
4. Any reader can select **Verify a decision**, choose the returned file and supply the two independently established fingerprints. Verification needs no private signing key. It checks both signatures, the designated reviewer, the exact request and the protocol template. Read the specific decision and reason. A valid signature can accompany a request for changes or a declined endorsement.
5. Optionally choose a local protocol during verification. The tool compares the signed text against the checked local version history. A current match means that the text, template and version agree. It cannot prove the two workspaces or projects have the same owner. A prior-version match does not cover later edits, even a restoration to identical wording with a new version number. Keep the signed files separately from the history. They are never attached to the project automatically.

## What the record covers

The signature covers the title, template, numbered version and ordered text sections. Inspect those sections for identifiers before export. Private change notes, project IDs, run IDs and summaries, data, evidence attachments, full texts, settings and credentials are excluded. The decision adds the reviewer's chosen verdict, rationale and local clock reading. Each request has a new identifier. Another request for the same text requires its own response. The implementation uses the browser's non-exportable signing key shared with [independent screening](INDEPENDENT-SCREENING.md).

This check establishes what two keys signed. It cannot determine who controlled them, enforce independence, confirm permission, supply a trusted time, revoke an earlier response or detect a conflicting file someone withheld. Keep an authorized decision register and resolve competing responses with the reviewers. A signed record conveys no ethics approval, registration, clinical endorsement or deployment authorization.

Use `node --test tests/protocol-signoff.test.mjs` for the exchange and history rules. [The browser test](../tests/protocol-signoff-browser.py) runs the exchange in three isolated profiles with generated drafts, including a later version, a phone viewport and a modified decision.
