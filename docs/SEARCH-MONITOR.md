# Saved search monitor

Run a search in **Evidence**, then open **Library → Saved search monitor** (`#library/monitor`). Choose the saved search, check its text, filters and sources, then choose **Refresh**. The first usable response from each source establishes a separate reference. Refresh again to review changes. The monitor shows unread counts, a local notification when changes arrive and links to the source records. Marking notices read leaves them available for review.

Opening, reloading or selecting a search starts no requests. Only **Refresh** sends the query and applicable filters to its listed sources through the existing Europe PMC, PubMed and ClinicalTrials.gov clients. The literature-only free full-text filter does not apply to trials. Keep private details out of queries. **Stop refresh** discards the pending comparison. An in-flight request or client retry may still finish. Changing project or leaving the view also discards pending results. There is no background polling, email or push service.

## How to interpret a notice

| Notice | Meaning |
| --- | --- |
| New in complete results | This identifier first appeared between two complete responses for the same search and source. A previously missing record can reappear this way. |
| New to the observed window | This identifier was outside the retained references. Ranking, indexing changes or the page limit can explain its appearance. |
| Metadata changed | The source returned the same identifier with a different fingerprint of selected metadata. Open the record to inspect it. |
| Trial marked withdrawn | ClinicalTrials.gov changed a previously known status to `WITHDRAWN`. A newly encountered trial already listed as withdrawn gets an ordinary arrival notice. |
| No longer returned | A record from the last complete result set is missing from another complete result set. Check the source. Absence alone establishes neither withdrawal nor retraction. |

The monitor compares records by source and identifier. The same paper can generate separate notices from two indexes. **Evidence** uses merged results and its own historical key list. Its earlier search counts do not establish complete source coverage. Running the monitor leaves those counts, the saved query, library papers, screening decisions and PRISMA inputs unchanged.

## Response checks

Each selected client gets up to three pages of 20 rows. The coverage table reports pages received, distinct rows observed, the source total and the time of the latest reference and complete response. A complete response has a positive stable total, that many unique identifiers and no further cursor or offset. This describes the response as normalized by the installed client. It cannot establish completeness of an external index, detect a source omission hidden by the client, or guarantee that records stayed fixed across requests.

- A full 60-row window with more pages possible supports arrivals and changes among observed identifiers. No absence notice can arise from a capped response. The prior complete membership remains available, with observed metadata updated for known rows.
- A failed first request, missing later page, malformed result, duplicate identifier, changing total or inconsistent pagination leaves earlier references intact. Other selected sources can still complete their comparisons.
- An empty normalized response can also indicate a missing result list. It never replaces a nonempty reference or supports disappearance. Without any earlier reference it creates an empty observation so subsequent arrivals can be shown conservatively.

Fingerprints cover normalized title, year, authors or sponsor, journal or trial design, DOI, PMID, PMCID, type, availability and publication types where returned. Trials also include status, enrollment and conditions. Case differences in DOIs, extra whitespace and ordering of type or condition lists are normalized. Citation counts and abstracts are excluded. Metadata hashes support comparisons only. They cannot authenticate a source or a workspace backup.

## Local history and removal

The top-level `project.searchMonitoring` field retains up to six comparisons per project. Each keeps the latest complete membership and limited window per source, up to 180 recent notices and a count of older unread notices whose details have expired. The combined monitoring field is limited to 2 MiB. Reduce the number of comparisons if the limit is reached.

Stored details include source identifiers, titles shortened to 240 characters, years, trial statuses, reference and check times, coverage, read state and comparison hashes. No extra query copy, response URL, source credentials, pagination token, abstract or raw error is stored in that field. Manual project sync excludes monitoring history. Saved searches themselves follow normal project sync rules. Full workspace exports include the monitoring field and should be protected accordingly.

Changing a query, filters or selected sources under an existing identifier requires clearing the old comparison. **Clear comparison** removes that history after confirmation. Removing a saved search in Evidence can leave an unmatched history. Use **Remove unmatched histories** to delete those separately. Unreadable imported monitoring data is left intact until explicitly cleared.

## Rehearsal

Run `node tests/search-monitor.test.mjs` for generated comparison, privacy, cancellation and integrity checks. Run `python tests/search-monitor-browser.py` with Playwright and Chromium for the desktop and narrow-screen workflow. The browser fixture uses disposable loopback profiles, injects synthetic source responses and blocks outbound routes. Neither test verifies live index behavior.
