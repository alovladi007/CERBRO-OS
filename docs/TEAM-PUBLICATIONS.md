# Review a frozen team publication

[Project sync](SYNC.md) can keep an exact shared revision for review on a
PostgreSQL server. An owner or editor publishes a copy and designates a
different owner or editor in the same team. That account can accept it or
request changes once. The service checks the signed-in account. Two
accounts do not establish that two different people performed the work.

## What to review

1. Check the team and the local copy. Remove personal data, credentials and
   sensitive text, including anything in notes, searches and citations.
   Publication uses the normal sync fields. Local analyses, workspace
   settings, private revision notes and earlier protocol drafts stay local.
   Protocols may include links to runs the reviewer cannot access.
2. Explicitly publish for review and choose the reviewer. This creates a
   new server revision even if the text is unchanged. A stale base revision
   requires comparison against the server copy. An ordinary publication
   does not create a review request or preserve a separate snapshot.
3. In another profile, the reviewer signs in to the same team and opens
   the release itself. Check the project ID, release ID, revision, content
   fingerprint and actual text. Refresh before deciding. Request changes
   if the contents or underlying evidence are insufficient.
4. Confirm the recorded verdict and server time in a separate signed-in
   profile. Only a current release with active authority can represent
   the current publication. A decision cannot be edited. Publish a new
   revision for another review.
5. Treat an exported copy as team data. It can contain the complete shared
   project and the display names of the publisher and reviewer. Verify the
   release against the authenticated service before relying on a saved
   file. No signing key, independent timestamp or portable identity proof
   is issued by this workflow.

A decision applies to the shared document. It does not certify the linked
studies, linked local runs, ethical approval or fitness for clinical use.
[Protocol signatures](PROTOCOL-SIGNOFF.md) and [worker receipts](TEAM-REPLAYS.md)
answer different questions about a signed text and a replayed calculation.

## Check a handoff in a second profile

Sign in to the intended service. Open **Account → Team publication review**
and load publications. Inspect the required revision and check the team,
project and release IDs against the intended handoff. A name, revision
number or project fingerprint alone can be shared by unrelated records.
The app checks the project fingerprint, including its modification time.

Open **Compare a saved review or a reproducibility bundle locally**. The
comparison uses the authenticated response already on screen. You can
disconnect after opening it. Nothing in either file is uploaded, added to
the workspace, or used to authorize an action. The response reflects the
last server check. Reconnect and reload publications to check later
decisions, departures or removals.

### Saved team review

Choose the original JSON from **Download review record**, then **Check
saved review**. The checker reads UTF-8, recomputes both project hashes
and compares the team, project, release, revision, publication time,
project contents, displayed actor labels, decision and server decision
time. Permissions and assignment flags vary with the signed-in account.
The checker validates their format and ignores them for matching.

| Result | Interpretation |
| --- | --- |
| Match | The compared fields agree with the opened response. A historical match conveys no current review authority. |
| Outdated | A previously pending review has a decision now, or the opened revision has been superseded or retired. These are possible state changes. The file cannot prove its own history. |
| Difference | Another release, a changed project, conflicting verdict or time, changed labels or contradictory lifecycle requires investigation. Refresh the server view. Membership changes and deletion can change the displayed names. |
| Cannot verify | The file is unsupported or damaged, its fingerprint disagrees with its contents, or its limits were exceeded. Request an original export and compare against the server. |

Use the original two-space JSON with its final LF. The checker rejects
duplicate keys, extra review fields and unexpected decisions. Its local
limits are 8 MiB, 20 levels of nesting and 300,000 opening brackets, opening
braces, colons and commas in total outside strings. An unusually large
formatted export can exceed these limits even though the compact project
fit the sharing limit. Inspect it against the authenticated service.

### Portable protocol wording

Select the intended team protocol explicitly. Enter the
[reproducibility bundle](PROJECT-BUNDLE.md) SHA-256 received through a
separate channel, choose the original bundle (up to 128 KiB) and select
**Replay and compare protocol**. For fully offline comparison, install
the same app release first and disconnect once the publication is open.
An online browser may request uncached method modules from the app host.
Those asset requests can reveal the study selected for replay.

Use the displayed bundle digest, which
differs from a hash of the formatted bytes. The app first verifies the
bundle and replays its selected calculations. It then compares the
template, explicit version, title, ordered field labels and text, including
empty optional sections. An older draft without an explicit version
cannot establish a numbered match. Normalization during bundle export,
including trimming surrounding whitespace, can cause a difference.

A match identifies the same numbered wording. The text digest uses the
same representation as [signed protocol decisions](PROTOCOL-SIGNOFF.md).
The portable bundle omits team IDs and local run links. Matching wording
cannot establish the origin of the bundle, tie its calculations to a team
release, or extend an approval. Check calculation decisions separately
with [signed assessment](BUNDLE-ASSESSMENT.md).

Use **Clear local comparisons** to discard selected files and results.
Changing inputs clears the affected result and requires a fresh confirmation
before a team decision. Switching revisions clears both comparisons.

## Access and retention

- All current members, including viewers and people added later, can read
  retained releases. Only the designated reviewer can decide. Even a team
  owner cannot override a decision or decide instead of that reviewer.
- New publications, including ordinary updates, make earlier releases
  historical. An identical project hash on another revision never transfers
  approval. A new document with a reused project ID has a different release
  ID. Imported file pilots have no previous release authority.
- Leaving the team or losing owner/editor eligibility permanently retires
  the releases involving that account. Rejoining cannot reactivate them.
  A prior verdict remains historical. Members see **Former member** for
  someone who has left. Deleting an account clears the actor reference and
  replaces the label with **Deleted account**. The team keeps the frozen
  project and any historical decision. Text written into the shared
  document may still identify people.
- A team can retain 100 releases, subject to a separate 16 MiB archive
  limit including 8 KiB reserved for each release's metadata. The ordinary
  project limits still apply. Owners can explicitly remove a release and
  its decision. Removal does not delete or renumber the current project.
  Deleting a project or team removes all its releases. Keep authorized
  copies separately where retention is required. Existing exports, device
  copies and operator backups have their own retention and deletion rules.
- Account export contains only publication metadata for that account as
  publisher or assigned reviewer, including its own review decisions.
  It can include earlier teams. It omits colleagues' names and the frozen
  snapshots. The bounded account activity log records creation, decisions
  and explicit removal with actor, time, team, project, release, revision,
  fingerprint and any verdict. Account deletion removes that account's
  activity. Membership changes have their usual activity events. This
  history is neither permanent nor independently tamper-proof.

## Service contract

Require `GET /api/sync/status` to return `publications: true`. Older
servers and the file pilot do not provide this API. Never retry a review
request as a normal sync write. Use the existing authenticated session,
matching origin and CSRF token for writes.

Use `GET /api/sync/projects/{projectId}?teamId={teamId}` to download a
current team copy. Supply exactly one team ID and verify it on receipt.
Include `teamId` and `baseRevision` in ordinary team updates and deletions.
Project IDs alone can occur in multiple teams or in a personal account.

The routes below share the prefix
`/api/sync/publications/{teamId}/{projectId}`.

| Method and suffix | Purpose |
| --- | --- |
| POST `/publish` | Supply exactly `baseRevision`, `project` and `reviewerId`. Use zero for a new project. Returns project metadata plus `releaseId` and `projectHash`. |
| GET at the prefix | Returns current project metadata, `canPublish` and summaries in decreasing revision order. |
| GET `/{releaseId}` | Returns `release` and the exact frozen `project`. |
| POST `/{releaseId}/decide` | Supply exactly `revision`, `projectHash` and `verdict`. Verdict is `accepted` or `changes-requested`. Returns the updated `release`. |
| POST `/{releaseId}/remove` | Supply exactly `revision` and `projectHash`. Owner only. Returns `removed: true`. |

Each summary includes the release ID as `id`, team, project, revision,
hash, publication time, publisher and reviewer labels, `mine`,
`assignedToMe`, `current`, `retired`, `canDecide`, `canRemove` and
`decision`. A decision is null or contains `verdict` and `at`.
The SHA-256 uses the server's canonical JSON fingerprint of the entire
stored sync projection, including any `updatedAt`. The browser's ordinary
sync status comparison omits that field. A conflict response requires
refreshing the current release. Access can also change between requests.

## Recovery and qualification

The service encrypts each snapshot and its separate review metadata using
the existing store. Release identity, team, project and revision must
agree during decryption. The database indexes IDs, actor references,
revision, retirement and decision presence. Record sizes are also visible.
The application server can decrypt the content.

Include `cerebro_publications` in the [PostgreSQL recovery inventory](POSTGRES-RECOVERY-INVENTORY.md).
Version 3 authenticates eight groups, checks historical snapshot hashes
and corresponding comments, verifies live release pointers and compares
the sealed assignment and decision contents across restores. It excludes
random encryption IVs from the comparison. Version 2 inventories predate
this table and cannot verify it. Capture a new reference from the approved
source after migration. Reconcile later departures, approvals and deletions
before making an isolated restore accessible.

Run `node --test tests/team-publications.test.mjs` for generated controls.
Run `node --test tests/publication-handoff.test.mjs` for local handoff
checks. The PostgreSQL path in `tests/team-publications-browser.py` exercises
two profiles, offline checks, a stale review, a different release and
clearing the comparison at phone width.
Run `node --test --test-concurrency=1 tests/accounts.test.mjs tests/restore-inventory.test.mjs`
with the [disposable PostgreSQL tools](CI-QUALIFICATION.md#disposable-postgresql-fixtures).
Verify that the database cases actually ran. Successful local tests cannot
establish independent authorship or production recovery guarantees.

## Local qualification on December 29, 2026

Five in-memory publication tests, two selected account tests and all five
inventory tests passed without skips. The selected cases covered the file
fallback and a disposable PostgreSQL team. The account test used colliding
project IDs across a personal copy and two teams. It verified that exactly
one of two competing decisions succeeded. An identical republication had
no verdict. Role loss, rejoining, account deletion, stale decisions and
snapshot substitution were checked separately.

The version 3 recovery exercise found 14 differences in the stale restore,
including one changed publication. The fresh restore matched across eight
groups. Changing the restored retirement flag without the corresponding
sealed state was rejected. These were generated records on loopback.
No production service, external reviewer or recovery time objective was
tested.
