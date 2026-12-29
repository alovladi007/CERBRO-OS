# Research notebook

Open **Library → Research notebook** (`#library/notebook`) for the active project. Use it to connect a dated experiment to a protocol draft, analysis runs, data and a figure. Keep identifiers, credentials, raw measurements and private paths out of the text. Each save permanently retains the entered text in that project's history, including earlier versions after a correction.

## Record an experiment

1. Choose **New entry**. Enter a title, experiment date and observations. The date describes the experiment. A separate timestamp records the save according to the browser clock in UTC. Add the question, procedure and next steps as useful. Include failed checks, exclusions and uncertainties.
2. Optionally select a saved protocol and up to eight analysis runs. Search by tool, UTC date or input fingerprint prefix. The notebook accepts uniquely identified, versioned protocols and current v2 provenance records. Duplicated IDs, unsupported records and individual records above 1 MiB cannot be attached. Save or repeat the analysis in the appropriate tool if a previous run lacks current provenance.
3. Under **Data and figure fingerprints**, give each item a short nonidentifying local alias. Enter a 64-digit SHA-256 hexadecimal digest or choose a nonempty file up to 8 MiB to calculate it in the browser. Larger files can use a separately established digest. Selecting a file retains its digest and your alias only. The notebook saves no file handle, filename or file contents.
4. Choose **Save entry** and check the storage indicator. Unsaved edits are lost on navigation. If storage fails, immediately export the whole workspace from Library and protect that file. Browser quotas can be smaller than the notebook limit of 500 saved revisions or 4 MiB of compact JSON per project.

The index filters current entries by title and experiment date. Choose an entry and use **Revision history** to inspect earlier observations, timestamps, source checks and correction reasons. **Append correction** always starts from the latest version. It requires a substantive change and a reason. Earlier revisions remain unchanged. A change to the reviewed sources alone is sufficient. Review changed or unavailable links explicitly when amending.

## Check the record

| Evidence | What the notebook checks |
| --- | --- |
| Revision | Each SHA-256 covers the schema, project ID, exact dated text and references, sequence, revision, correction reason, previous project revision and previous revision of this experiment. The outer record uses UTF-8 JSON with recursively sorted object keys. |
| Protocol | The local ID, saved version and SHA-256 of the full serialized draft must match. The link opens the current draft. Historical protocol text is not copied into the notebook. |
| Analysis | The run's exact stored serialization is fingerprinted, including method, timestamp and summary. The notebook rechecks the result summary and the input when retained using the original provenance encoding. Omitted inputs and unstored full results cannot be recomputed. The link opens Library run history. |
| Data or figure | Select a file again in the saved entry to compare its bytes with the saved digest. No file is reopened automatically. A matching digest says nothing about consent, provenance or scientific quality. |

The protocol and run checks use SHA-256 over the UTF-8 bytes of `JSON.stringify` in stored property order. Even a property reordering can mark a source changed. Opening a saved revision compares its references with the active project's current records. Missing, ambiguous, oversized or inconsistent records are reported separately. Removing a protocol or clearing run history leaves the earlier reference in the notebook. A match does not replay an analysis.

Changing a stored entry, breaking a revision link or transplanting an intact notebook to another project fails verification. The notebook locks its editor and excerpt export in this case. Preserve a whole-workspace backup, compare the latest digest under **How changes are checked** with a separate trusted record, and restore only a reviewed backup. Restoring a workspace replaces **all** projects in that browser.

Someone controlling local storage could rewrite the entire chain, delete it or restore an older internally consistent copy. The browser clock can also be changed. A local notebook alone cannot prove authorship, priority, preregistration or an audit-grade timestamp. Keep independently protected dated backups.

## Share deliberately

The per-project `researchNotebook` field stays outside manual project sync and external review bundles. It is separate from the project notes and protocol history. **Whole workspace backups include all notebook revisions, source identifiers and fingerprints** and can expose sensitive material.

**Share an excerpt** applies to one displayed revision. No optional fields are selected initially. Choose individual text sections, the experiment date or source fingerprints. The preview shows the exact Markdown bytes as text. Acknowledging the preview enables **Download Markdown**. Changing a field clears that acknowledgment. The filename is always `experiment-note.md`.

The writer quotes selected lines, escapes markup and link punctuation, and refuses several common patterns for identifiers, credentials, private paths and data rows. If it flags a field, deselect it or append a corrected revision. It never automatically includes the project name, source IDs, aliases, protocol text, raw inputs, result payloads or previous revisions. The optional fingerprints can still identify source material. No filter reliably anonymizes prose. Review the entire excerpt and sharing permissions yourself.

## Checks

```sh
node --test tests/research-notebook.test.mjs
python tests/research-notebook-browser.py
```

The [Node controls](../tests/research-notebook.test.mjs) cover chain integrity, prior edits, source changes, stale writes, private inputs, Markdown output and the actual sync, backup and review-bundle projections. The [browser fixture](../tests/research-notebook-browser.py) uses generated inputs, local-only requests and keyboard interaction at desktop and phone widths.
