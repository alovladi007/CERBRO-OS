# Organisation sign-in after restoring a local service

The [recovery test](../tests/oidc-recovery.test.mjs) checks what two returning
team members can see after the encrypted single-server pilot is restored.
It uses the [existing sign-in implementation](../server/oidc.mjs),
[team API](../server/sync-api.mjs), [file store](../server/sync-store.mjs)
and [offline restore command](../scripts/restore-sync.mjs). All accounts,
grants, keys, projects and storage are generated for the test.

## Reproduce

Run from the repository on Linux with Node 20 or later. The standard
`npm test` pattern also discovers this file. It needs no institution,
credentials, database, browser, external packages or network access
beyond local loopback.

```sh
node --test --test-concurrency=1 tests/oidc-recovery.test.mjs
```

The parent uses a fresh private temporary directory, sends generated data
through pipes and passes a generated key only to the temporary workers and
restore command. It supplies a minimal environment to child processes.
Nothing is copied into a configured service directory. The test removes its
temporary directory on completion. A failure reports a test location
without printing grant, account, project or cookie contents.

## What is checked

1. A source service starts in its own Node process on an operating-system
   assigned port on `127.0.0.1`. Two generated identities sign in using
   an in-memory issuer. The test checks the PKCE challenge against the
   exchanged verifier, uses ES256 signatures and multi-audience claims
   with an authorized party, and changes the signing key between grants.
   The fixture advances the service clock past the key refresh interval.
2. The owner creates a team. The second member accepts a viewer invitation.
   The owner saves two revisions of one shared project. The test records
   the digest of the complete project response read by the viewer and
   requests a snapshot while both sessions are active. A third revision
   is deliberately committed after that snapshot. The source service
   drains and the process exits.
3. The restore CLI in a separate process must produce a new private
   destination, restore two users and one project, and revoke two sessions.
   The test checks the encrypted source and selected snapshot again after
   recovery. Both must remain byte-for-byte unchanged.
4. A fresh service process uses the restored directory with registration
   closed. Both original session cookies have lost access. A new member
   cannot register. A legitimate callback delayed past the ten-minute
   window must restart sign-in without a token exchange. A fresh login
   with the original issuer and subject resolves each returning member
   to the original account even though their preferred names have
   changed. The owner and viewer must retain their roles, read the exact
   saved revision and sign out independently. The post-snapshot change
   remains absent from the recovered project.

The test exercises HTTPS-origin cookie attributes using local HTTP at
the application boundary. The identity endpoints use an injected
transport that signs generated claims in memory. It never connects to
a real provider. A synthetic service clock drives grants and expiry.
Elapsed times use the parent process's monotonic clock and include
process startup and exit.

## Local run

A one-CPU Linux run with Node 24.24.0 passed on December 29, 2026. Both
returning users recovered revision 2. The test accounted for exactly
one later committed project revision outside the backup.

| Phase | Elapsed | Peak service process RSS |
| --- | ---: | ---: |
| Create and stop the source service | 8.009 s | 58,792 KiB |
| Check source files, restore via CLI and check destination | 1.614 s | Unmeasured |
| Start the restored service, verify accounts and content, then stop | 6.692 s | 59,588 KiB |

The phases describe a small generated workload on a shared machine.
Timing excludes parent teardown. The peaks come from the two service
processes individually. No provider latency, operator response, durable
backup transfer or customer recovery time was measured.

## Remaining release decisions

All three processes use one host and one filesystem. This rehearsal
does not qualify independent backup media, a managed database, a real
institutional identity provider, MFA, TLS termination or browser cookie
behavior. It does not reconcile post-snapshot account deletions, credential
changes, invitations or project edits. Use the [operator release
procedure](SYNC.md#production-release-gate-operator) and
[PostgreSQL rehearsal](SYNC.md#postgresql-recovery-rehearsal) for their
respective scopes. Real recovery and independent review remain open
in the [release plan](ROADMAP.md).
