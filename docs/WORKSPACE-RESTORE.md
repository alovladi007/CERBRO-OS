# Restore a workspace backup

A full workspace backup contains **all projects and browser settings**, including any saved NCBI API key. It can also include local protocol histories, revision notes, research notebooks, study plans, search alerts, citation receipts and analysis records. Protect the JSON file as private material. For a bibliography, use [citation exchange](REFERENCE-EXCHANGE.md). For a shared project, review [the manual publication boundary](SYNC.md).

## Before replacing a workspace

1. In the destination browser, open **Library & provenance** and select **Export workspace**. Keep that file separately if you need to retain the current projects. A restore replaces the entire workspace.
2. Use **Restore backup** to select a trusted UTF-8 workspace JSON file up to 100 MB. File checks run in the current tab. Wait for any pending saves to finish.
3. Review the number of projects and saved citations. **Cancel** leaves your current work intact. Confirm **Restore backup** to replace all projects and settings. If the workspace changes during the check or confirmation, select the file again.
4. Check the active project, the project menu and the relevant histories. Reload the application to verify that the workspace persisted. Check source settings before running a connected search.

## What the checks cover

The Library checks the backup format and project structure, including projects outside the active view. Older Cerebro OS backups can lack revision histories. A supported single-project AXON backup is rejected if migration would silently discard papers, protocols or analysis runs.

For records that are present, the Library checks protocol history against the current draft, notebook revision chains, saved search monitoring structure, citation receipt counts and study plan history. An intact plan can still need review if a linked run, protocol or source has changed or disappeared. These checks do not establish authorship, recreate missing history, verify original input files or prove that a backup is complete.

A failed check identifies the affected section and project number when available. The current workspace remains in place. Keep the original file and try a known good copy. If browser storage fails after confirmation, follow the recovery banner and export the current tab before closing it.

## Verification

The generated fixture in [workspace-preflight-browser.py](../tests/workspace-preflight-browser.py) uses separate desktop and narrow-screen profiles, a local application server and a simulated source connector. It exercises a damaged history in an inactive project, cancellation, changes during confirmation, successful replacement and reload. The [Node checks](../tests/workspace-preflight.test.mjs) also cover migration and blocked study plans.
