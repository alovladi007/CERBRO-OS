# Exchange project references

In **Library & provenance**, open **Exchange references** (`#library/exchange`). Choose a CSL-JSON bibliography exported by a reference manager. The file stays in the browser. The preview shows its SHA-256 fingerprint, counts and the first 20 rows. Filter by status, check individual citations or select all new citations across pages. Only **Import selected** writes to the project. Discarding or leaving a preview drops the selection.

**Export CSL-JSON** downloads citation metadata from the current library. If the export has several parts, select and download each part separately. A new project can preview these files with the same rules. Importing back into the original project detects existing citations. For complete workspace recovery, use the library's workspace backup.

## What transfers

The adapter supports a subset of the Citation Style Language JSON format. Each file is a UTF-8 JSON array of 1 to 1,000 objects, up to 2 MiB. Each object needs a supported type, a plain title and at least one usable DOI, PMID, PMCID or public HTTPS URL. For example, the following generated entry illustrates the format.

```json
[
  {
    "id": "example",
    "type": "article-journal",
    "title": "An illustrative bibliography entry",
    "author": [{"family": "Ng", "given": "E."}, {"literal": "Example Group"}],
    "issued": {"date-parts": [[2024, 2, 29]]},
    "URL": "https://example.org/reference"
  }
]
```

| Field | Handling |
| --- | --- |
| Publication type | `article-journal`, `article`, `book`, `chapter`, `paper-conference`, `report`, `thesis`, `dataset`, `webpage` |
| Authors and editors | Up to 100 per list. Family name with optional given name, suffix and particles, or a literal creator. Structured names survive a CSL round trip. |
| Issued | One calendar date or range, with year and optional month and day. Supports Boolean `circa` or a separate literal date. |
| Publication details | Container title and short form, short title, publisher, publisher place, volume, issue, page, edition, ISBN, ISSN, genre and language |
| Identifiers | DOI in a conservative ASCII subset, PMID, PMCID, HTTPS link. Recognized resolver links must agree with the corresponding identifier. |
| Manager ID | Ignored on import. Downloads receive fresh sequential IDs. |
| Existing library records | Articles export as journal articles, preprints as articles with genre `Preprint`. Existing flattened author lists export as one literal byline. Trial registry records and unsupported native types are counted and excluded. |

Numbers in text fields become strings. Text is trimmed and normalized to Unicode NFC. For safety the adapter rejects markup, control characters, backslashes, formula-like prefixes and oversized fields. HTTPS URL checks exclude credentials, explicit nonstandard ports, IP literals and common local hosts. URLs with a query or fragment are dropped and counted when a usable identifier supplies a resolver link. Check the actual destination and public suitability of links and text yourself. The adapter does no network lookup or ownership verification.

Malformed UTF-8, repeated JSON keys, more than 32 keys per object, excessive nesting or complexity, and files outside the size or record limits stop the entire preview. In a valid array, invalid entries and unsupported publication types are counted separately. The omitted fields count covers ignored fields on successfully parsed records, including duplicates and conflicts. It includes unsupported creator and date fields and dropped URLs. Manager IDs are replaced separately. Abstracts, files, notes, tags and other unrecognized fields stay out of the saved citation. Downloads omit project metadata and report exclusions, invalid records, literal bylines and skipped fields in stored structured citations.

## Decisions and provenance

The importer groups matches across the file and the project using normalized identifiers, identical URLs, stable citation keys and normalized titles longer than 20 characters. Titles use Unicode letters and numbers, case folding by lowercasing, and normalized spacing. Distinct values of the same identifier type in one group or matches to multiple saved records block that entire incoming group. A match to one saved record is a duplicate. Otherwise only the first matching row can be selected. No fields are merged. Title matching may skip different publications with the same long title. Review conflict and duplicate rows against the original bibliography.

Each new key uses a SHA-256 digest of the first available DOI, PMID, PMCID or URL in that order. A preview is single use and bound to the current project and its library identities. Changes require a fresh preview. Existing screening decisions and older paired reviews block reuse of their keys. Imports add saved papers without creating searches or changing search identification counts. Keep original search records and reconcile review flow counts separately.

The library limit is 10,000 papers. Browser storage and the 2 MiB manual sync limit may constrain large projects sooner. Selected papers, including their structured citation fields, are part of project sync if you use it. Backups also contain local import receipts with time, file fingerprint and batch counts. Receipt history stays outside project sync and CSL export. The view shows the latest 10 receipts. Filenames and original file bytes are discarded. Protect backups since citations, fingerprints and project history can reveal sensitive topics. Opening links or requesting abstracts elsewhere in the application can use the network.

## Verification

Run `node tests/reference-exchange.test.mjs` for synthetic round trips, identifier conflicts, stale previews, unsafe input, sync boundaries and multipart exports. After route integration, run `python tests/reference-exchange-browser.py` with the project's Playwright environment for local keyboard, reload, export, duplicate and narrow-screen checks.
