# Comparing qualification sources across releases

Use [the snapshot script](../scripts/qualification_snapshot.py) with
a trusted checkout, Python 3.12 and local Git objects. This reads test
declarations and compares reviewed files without switching branches,
running code from the target commit, contacting GitHub or opening
research inputs. Every output reports `testsRun: 0`. Execution evidence
remains in the [separate operator reports](PRIVATE-QUALIFICATION.md).

## Compare the published source files

The [file manifest](QUALIFICATION-SOURCES.json) has byte SHA-256
`36cc21b6486d185cf6aef9d6fa4f9d1d866d06602c5529b20975a9bbc9d5a90c`.
It gives the full GitHub and local commit IDs, Git blob ID and SHA-256
for each reviewed test file and both runner scripts. Use the recorded
revisions explicitly. The default branch may have different history.

| GitHub revision | Files compared | Evidence preserved |
| --- | ---: | --- |
| [1838748](https://github.com/alovladi007/CERBRO-OS/commit/1838748aa98205268cb2b267272062dc2636ee05) | 19 | 17 optional suite files and two scripts at the report revision. No selection digest was recorded. |
| [cf17471](https://github.com/alovladi007/CERBRO-OS/commit/cf1747117ded039a35c5497a7b99550caefd6190) | 5 | All files for the [three selected methods](PRIVATE-SELECTION-3.json). |
| [719fe6a](https://github.com/alovladi007/CERBRO-OS/commit/719fe6ab422507999f681968691d11626622059c) | 4 | All files for the [two selected methods](PRIVATE-SELECTION-2.json). |

On December 29, 2026 the GitHub file contents and blob IDs for each
row matched those in the corresponding local commit. The original
[17-method report](PRIVATE-QUALIFICATION-17.json) also matched at
`1838748`. GitHub combines changes from multiple local commits. The
comparison covers the listed files only. Full inventories below were
computed from local history.

Use a checkout containing the current scanner and the reviewed JSON.
If the public objects are present locally, run each command from the
repository root. Missing history, mismatched files or a malformed
selection return exit 1 with `inventory-unverified`. A shallow clone
may lack the required commits.

```sh
sha256sum docs/QUALIFICATION-SOURCES.json
python3 -I -B scripts/qualification_snapshot.py \
  --commit 1838748aa98205268cb2b267272062dc2636ee05 \
  --sources docs/QUALIFICATION-SOURCES.json
python3 -I -B scripts/qualification_snapshot.py \
  --commit cf1747117ded039a35c5497a7b99550caefd6190 \
  --sources docs/QUALIFICATION-SOURCES.json --selection docs/PRIVATE-SELECTION-3.json
python3 -I -B scripts/qualification_snapshot.py \
  --commit 719fe6ab422507999f681968691d11626622059c \
  --sources docs/QUALIFICATION-SOURCES.json --selection docs/PRIVATE-SELECTION-2.json
```

The same commands accept the paired local IDs. The scanner checks
each selected method, input names, runtime, Node flag, test file and
runner hash against the saved preview. The first command compares all
optional suite files and leaves `verifiedSelection` null. The software
cannot infer which exact file revisions were used during that run.
To check a single source manually, pipe the Git blob bytes to SHA-256
and compare the blob ID and digest with the same path in the manifest.

```sh
git rev-parse 719fe6ab422507999f681968691d11626622059c:tests/test_cork_continuity.py
git cat-file blob 719fe6ab422507999f681968691d11626622059c:tests/test_cork_continuity.py | sha256sum
```

## Freeze a complete test inventory

```sh
python3 -I -B scripts/qualification_snapshot.py --commit "$REVIEWED_COMMIT" --check-checkout
python3 -I -B scripts/qualification_snapshot.py --commit "$REVIEWED_COMMIT" \
  --check-checkout --expect-inventory "$REVIEWED_INVENTORY_SHA256"
```

Supply a full local commit ID. Review the first report, preserve it
separately and supply its `inventorySha256` to a later comparison.
`--check-checkout` additionally compares HEAD, tracked tooling bytes,
executable mode, unexpected non-ignored files in scope and extra source
files under the test directories. Omit it for older revisions. An
unchanged count can hide a replaced method or edited workflow.

| Local commit | Tooling files | Routine Python methods | Optional Python methods | Browser files in routine CI |
| --- | ---: | ---: | ---: | ---: |
| `2b2040e2a4866487b00f7d5194f472019ece72e0` | 285 | 556 | 17 | 35 |
| `adc9b86eadce26f3c2ba66682d5fcf77a87653e1` | 293 | 588 | 20 | 37 |
| `e60f83499935966baf59e0e03fee9103dc0d2c53` | 308 | 639 | 22 | 40 |

The respective local inventory SHA-256 values are

- `4a40748bfeafde994a0b65feed6a81524981768e3b06013fe4d33af751c1c5bc`
- `f33b22895e192891ae2471b46e7ba87ee8aa1a9595e560423d0c3d082fbd6c97`
- `d866252e64f7d57b4e93430bad2c54d81a540d14089f2962d63587a883363d60`

Each inventory includes its own commit and Git tree. Never apply a
local inventory digest to a combined GitHub commit. The scanner used
for these comparisons had `scannerSha256`
`a20881a8de6d6d8a64bc3d5c621e1ceea8fe44cd6aea3db3b70c363709f34c1d`.
`scannerMatchesCommit` was false for all three earlier commits. A later
scanner can classify older files differently. Preserve both digests.

## Scope and limits

The current scanner reads regular blobs under `tests/`, `integrations/`
and `.github/workflows/`, the three qualification scripts, top-level
`scripts/requirements*.txt`, `package.json` and `package-lock.json`.
It checks Git object IDs before staging bytes in temporary storage.
Limits are 4,096 files, 2 MiB per file, 32 MiB total and 1 MiB for
each reviewed JSON input. Use trusted local repositories.

The inventory digest covers commit, tree, a file and mode manifest,
discovery output including exact method IDs and the per-suite input
routes. Structured hashes use sorted compact ASCII JSON with no trailing
newline. File hashes cover raw bytes. The scanner digest covers the
three current tooling scripts. Hashes permit comparison without proving
operator identity, authorization, dependency installation, transitive
imports, hosted CI status, measured outcomes or scientific validity.

## Verifying the joint run of 25

The [additional manifest](QUALIFICATION-SOURCES-25.json) has SHA-256
`27d9134698cfeffe5bdb2297954751c2271b892188eeb28b7cdaa0abda1a4d75`.
The separate file preserves all prior manifest and selection hashes.
Run these commands from a clone containing the indicated branch history.

```sh
python -I -B scripts/qualification_snapshot.py \
  --commit 561772360bfacf2a9807d8a9be2663c77e2d522f \
  --sources docs/QUALIFICATION-SOURCES-25.json \
  --selection docs/PRIVATE-SELECTION-25.json
node scripts/pilot-release.mjs --check
node --test tests/pilot-review.test.mjs
```

The first command checks 27 files against the recorded revision.
The second checks the generated browser release against its inputs.
The last compares the ordered rows of the [two runs](PRIVATE-QUALIFICATION.md#combined-replay-of-25-methods),
recomputes the selection commitment and verifies the mapping to the
individual file hashes. None of these commands reads the underlying data.

## Verifying the expanded 27-method selection

The [expanded manifest](QUALIFICATION-SOURCES-27.json) SHA-256 is
`7aea7e2cd627bcaf6b9498b8308f08bd8b1bf237e68da1443378972a7c69d395`.
Use the following invocation for the expanded run. Retain the previous
commands when reviewing the two earlier attempts.

```sh
python -I -B scripts/qualification_snapshot.py \
  --commit f8bf763c128a2e4418fa42a095ffd7201ba23456 \
  --sources docs/QUALIFICATION-SOURCES-27.json \
  --selection docs/PRIVATE-SELECTION-27.json
```

The pilot release checks include all three invocations and verify the
overlap in the selected test files. The expanded selection’s runner
and discovery code have separate fingerprints.
