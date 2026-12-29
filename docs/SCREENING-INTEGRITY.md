# Manual screening and review stages

Open **Screening** in the active project to review saved citations. The queue starts with unscreened records. Use **Show → All records** to inspect earlier decisions. Each manual decision belongs to a single saved citation in this project.

## Make and undo a decision

- Use **I** to include, **M** for maybe or **E** to exclude. Keys **1–8** select an exclusion reason. Check the selected reason before excluding. **J** and **K** move between records without deciding.
- **Undo** or **U** reverses the last manual decision made during this visit to Screening. Undo is still available after deciding the last paper. Repeated Undo works in reverse order while the citation and corresponding decision still match.
- Leaving Screening, switching projects, restoring a backup or reloading ends this Undo history. A later edit, removal or duplicate key can also prevent reversal. The original decision stays in the project until a successful edit. If saving fails, use the workspace recovery banner and keep a [full backup](WORKSPACE-RESTORE.md).

When a saved abstract is missing, the app can request it from Europe PMC or PubMed using the publication identifier. These requests disclose that identifier to the source. A late response cannot replace the abstract of the next citation. The queue keeps newly fetched text in memory for this visit. It does not automatically attach that text to the saved reference or a shared copy. Check the title, source record and full text as required by the protocol.

## Preserve applied reviews

An applied title and abstract or full-text decision is read-only in the manual queue. This also applies to a retained prior decision or a paired ledger with evidence of an applied stage. **Check source stage** indicates incomplete stage information. Compare the [independent review](INDEPENDENT-SCREENING.md) with the original signed file before making corrections. These safeguards cannot authenticate a ledger in a workspace backup.

**Export decisions** keeps the original nine CSV columns and appends `stage`, `priorDecision`, `priorReason` and `priorDecidedAt`. The stage is `manual`, `abstract`, `full-text`, `unresolved` or empty for a citation without a decision or stage. The prior fields describe the retained decision before a full-text review. Treat exported titles and other citation text as data when importing a spreadsheet.

The diagram and top-level counts use the latest decision for each citation. **Counts (JSON)** adds separate `stages.titleAbstract` and `stages.fullText` tallies. Manual votes count in the title and abstract stage. A full-text row contributes its retained prior vote to the earlier tally. A missing prior increments `stages.missingPrior`. An unresolved stage increments `stages.unresolved` without assigning its decision to either stage. A paper assessed at both stages can appear in each tally. Never sum these as distinct publications. Reconcile overlapping searches, retrieval, exclusions and reports of the same study before publication.

## Generated checks

From the repository root, run the Node controls for project isolation, delayed lookups, ordered Undo and stage-aware exports. The optional Playwright script uses isolated profiles and a simulated abstract response at 390 and 1,440 pixels.

```sh
node --test --test-concurrency=1 tests/screening-integrity.test.mjs
python tests/screening-integrity-browser.py
```
