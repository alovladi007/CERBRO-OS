# Restore a workspace backup

A full workspace backup contains **all projects and browser settings**, including any saved NCBI API key. It can also include local protocol histories, revision notes, research notebooks, study plans, search alerts, citation receipts and analysis records. Protect the JSON file as private material. For a bibliography, use [citation exchange](REFERENCE-EXCHANGE.md). For a shared project, review [the manual publication boundary](SYNC.md).

## Backup or archive

**Export workspace** in the Library or command palette takes a snapshot of the current tab at the time of the request. It writes compact UTF-8 JSON without dropping projects, settings or history to meet the size limit. The app checks that exact file against the restore rules before offering a standard `cerebro-workspace-DATE.json` backup. The inclusive limit is **100,000,000 bytes**, measured after encoding. Later edits need another backup. Verify that the file actually downloaded.

If the compact file exceeds the limit, the app is in recovery mode or the checks cannot be completed successfully, choose **Cancel** or **Save archive only**. The latter saves the complete tab snapshot as `cerebro-archive-only-DATE.json`. These files can help with offline recovery, but the app may refuse to restore them. A rename cannot fix oversize or damaged data. Retain the original storage and the archive, work on a separate copy and test any replacement in a clean browser profile before relying on it. A download cannot recover input data that was never stored.

## Before replacing a workspace

1. In the destination browser, open **Library & provenance** and select **Export workspace**. Keep that file separately if you need to retain the current projects. A restore replaces the entire workspace.
2. Use **Restore backup** to select a trusted UTF-8 workspace JSON file up to 100 MB. File checks run in the current tab. Wait for any pending saves to finish.
3. Review the number of projects and saved citations. **Cancel** leaves your current work intact. Confirm **Restore backup** to replace all projects and settings. If the workspace changes during the check or confirmation, select the file again.
4. Check the active project, the project menu and the relevant histories. Reload the application to verify that the workspace persisted. Check source settings before running a connected search.

## What the checks cover

The Library checks the backup format and project structure, including projects outside the active view. It rejects malformed analysis rows, unreadable dates and invalid saved-search counts. For current v2 provenance rows, it checks the presence and format of the ID, method version, timestamp, encoding and digest fields and requires stored input and result fields. An input can be an omission notice. These structural checks do not recompute the original analysis or authenticate fingerprints. Older runs with a tool name and readable date can lack IDs or hashes. The Library uses a numbered filename when downloading one of these runs. Older Cerebro OS backups can lack revision histories. A supported single-project AXON backup is rejected if migration would silently discard papers, protocols or analysis runs.

For records that are present, the Library checks protocol history against the current draft, notebook revision chains, saved search monitoring structure, citation receipt counts and study plan history. An intact plan can still need review if a linked run, protocol or source has changed or disappeared. These checks do not establish authorship, recreate missing history, verify original input files or prove that a backup is complete.

A failed check identifies the affected section and project number when available. The current workspace remains in place. Keep the original file and try a known good copy. If browser storage fails after confirmation, follow the recovery banner and export the current tab before closing it.

## If browser storage needs recovery

When basic saved records are unreadable the app stops ordinary writes. **Archive original storage**, when available, saves the original localStorage text or a JSON representation of the original IndexedDB value. **Archive current tab** captures what you see now, which can be an empty workspace or unsaved changes. Preserve both privately. If serialization fails, keep the tab open and preserve the browser profile.

For a readable but invalid saved workspace, a confirmed restore checks that storage has not changed since loading. It retains a local recovery copy of the original before replacement. The old AXON storage key is left intact. A newer save in another tab, insufficient storage or an inaccessible database can prevent replacement. Never treat a second copy in the same browser as an independent backup.

## Verification

The generated fixture in [workspace-preflight-browser.py](../tests/workspace-preflight-browser.py) uses separate desktop and narrow-screen profiles, a local application server and a simulated source connector. It exercises a damaged history in an inactive project, cancellation, changes during confirmation, successful replacement and reload. The [Node checks](../tests/workspace-preflight.test.mjs) also cover migration and blocked study plans.

[Archive tests](../tests/workspace-archive.test.mjs) use a reduced byte ceiling and simulated oversized input to test the real boundary logic without allocating a 100 MB file. The [archive browser fixture](../tests/workspace-archive-browser.py) checks ordinary and archive downloads, refusal and cancellation, separate storage and tab copies, and restoration into a new profile using generated records.
