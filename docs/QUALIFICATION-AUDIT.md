# Audit both routine Python groups on a frozen candidate

The [read-only auditor](../scripts/qualification_audit.py) checks the
`python` and `encoder` histories from the [resumable operator](QUALIFICATION-RESUME.md)
against the same frozen source. It computes one aggregate only after both
histories pass. It never starts a suite, imports candidate test modules,
modifies evidence or grants release approval.

## Collect independent inputs

1. Finish both groups in separate private directories. Record the exact
   commit, root tree and the mapping between them independently. A tar
   extraction can prove agreement with a tree but cannot establish which
   commit produced it.
2. Run `qualification_resume.py verify` for each group using its original
   environment. Retain the two complete, successful reports outside the
   ledger directories. Obtain each **final** `checkpointSha256` from
   that independent record. A previous prefix accepted for resumption
   cannot establish the final history. Do not take the expected hash from
   the ledger being checked.
3. Preserve the frozen source exactly, including file modes. Use a
   separate trusted tool checkout containing this auditor. It can check
   archives created before the auditor existed. The trusted and candidate
   copies of `scripts/qualification.py`, `scripts/qualification_resume.py`
   and `.github/workflows/approved-bids-pilot.yml` must be byte-identical.
   A change to the discovery rules, ledger contract or CI environment
   needs a compatibility review.
4. Preserve each original Python environment, Git, Node and the execution
   settings forwarded by `qualification.child_env`. Use the same filtered
   environment for both interpreters, including PATH, HOME, TMPDIR,
   locale and library search paths where applicable. Preserve absolute
   interpreter paths including virtual-environment symlinks. Do not replace
   them with the base interpreter reached by following the links.
5. Run on a trusted private POSIX host with no credentials or research data.
   Use the absolute path of the reviewed audit script. Keep both 0700
   evidence directories outside the frozen source and tool checkout.
   Each directory must contain only the original 0600 `qualification.json`,
   with no symlink, additional hard link, temporary file or active writer.

## Compare both ledgers

For an extracted archive use the following command in the preserved
execution environment. Omit `--archive` only for a pristine Git checkout
with the original HEAD and tree.

```sh
"$PYTHON" -I -B "$TRUSTED/scripts/qualification_audit.py" "$SOURCE" \
  --archive --commit "$COMMIT" --tree "$TREE" \
  --python "$PYTHON" --encoder "$ENCODER" \
  --python-state "$PYTHON_STATE" --encoder-state "$ENCODER_STATE" \
  --python-checkpoint-sha256 "$PYTHON_FINAL_HEAD" \
  --encoder-checkpoint-sha256 "$ENCODER_FINAL_HEAD"
```

The auditor locks both directories without waiting. Run only after the
original processes, including surviving children after a parent eviction,
have exited. A busy directory, an uncommitted staging file or an unfinished
attempt holds the audit. Resolve interruptions with the resumable operator
under the original conditions and retain new final checkpoints. Never repair
or edit a ledger to make an audit pass.

Two small metadata probes run serially in the original interpreter
environments, with private inputs stripped. Their working directories
contain only their respective locked ledger. The auditor only reads the
candidate as files. It rechecks the source tree at the end, including
non-test code, documentation, data commitments and file modes.

## What a complete report means

A zero exit and `status=complete` mean both ledgers agree with this local
comparison. The deterministic `cerebro-qualification-audit-v1` report
contains no file paths, individual test names, child output, account
information or distribution lists. Preserve it with the original reports.
Even timing and history fingerprints may be sensitive. Review before sharing.

| Check | Evidence |
| --- | --- |
| Candidate | Explicit commit and Git tree, complete source SHA-256 and static discovery digest. Both groups must bind exactly the same candidate. |
| Runtime | Each interpreter reruns the original runtime fingerprint procedure. This includes the active environment, installed distribution inventory and executable byte digests. The two groups must have distinct identities. |
| CI profile | The auditor checks Python 3.12 and active package versions via `importlib.metadata.version`. In a layered installation the first active distribution determines the profile. Later duplicates remain part of the original full runtime fingerprint. |
| Coverage | Each group must have every discovered suite credited exactly once. Suite paths and declared test IDs must be unique across groups. The source-bound declaration list and permitted data-gated skip map have separate SHA-256 fingerprints. |
| Evidence | Each full canonical ledger is read again under lock. Its event chain must terminate at the independently supplied final head, with no open claim, duplicate pass or unknown outcome. |
| History | Counts include all failures, timeouts, interrupted attempts and retries. `cleanFirstPass` is false after any retry. `timedAttempts` and `untimedAttempts` separate measured durations from unknown time lost to interruption. |

The [reviewed Linux workflow](../.github/workflows/approved-bids-pilot.yml)
uses MNE 1.10.2, nibabel 5.3.2, cryptography 46.0.3, h5py 3.15.1 and
scikit-learn 1.8.0 for both groups. Primary regression uses NumPy 2.2.6
and SciPy 1.15.3. The encoder profile uses NumPy 2.3.5, SciPy 1.17.0
and the CPU wheel identified as `torch` 2.8.0+cpu. No scientific package
is imported for version checks. Verify wheel provenance, native libraries
and platform independently. Version labels cannot prove package bytes.

`routinePasses` and `permittedSkips` derive from the exact discovery
binding and the original runner's credit rules. A recorded pass required
the declared IDs to be collected, started and stopped with the exact
permitted skips and an explicit completion marker. This audit has no raw
test transcripts from which to reconstruct individual assertions. It
cannot independently prove an earlier test actually ran or detect a
forged ledger paired with forged external checkpoints.

`measuredAttemptMs` sums durations over attempts with measurements. It
can include work on different groups that overlapped in time. It cannot
be interpreted as campaign wall time, CPU time or total cost.

The report binds the auditor file and both complete ledger digests.
To check `summarySha256`, remove that one field and apply the resumable
runner's `digest` to the remaining object. The fingerprint detects changes
relative to an independently retained value. It cannot authenticate a
reviewer.

## Holds and follow-up

A hold returns nonzero and no partial group credit. Treat missing output
or an unexpected schema the same way.

| Reason | Review |
| --- | --- |
| `arguments` or `invalid-inputs` | Confirm distinct directories, original absolute paths, two distinct final heads and correct options. |
| `python-storage` or `encoder-storage` | Check owner, permissions, files, locks and the exact external checkpoint. |
| `candidate-mismatch` | Recheck source bytes, Git metadata or archive mode, modes, extra files and trusted helper compatibility. |
| `python-runtime` or `encoder-runtime` | Recreate the original interpreter path, execution settings, active package order, Python version and external tools. |
| `python-history` or `encoder-history` | Investigate candidate or discovery mismatch, altered evidence, interrupted claims or an incomplete group. |
| `evidence-changed` | Stop concurrent writers and obtain a fresh independent comparison. |

This comparison excludes Node, browser, database fixtures, optional private
replay, external services and deployment. A local result cannot establish
hosted CI status or authorize publication. Follow [CI qualification](CI-QUALIFICATION.md)
for the remaining evidence.

## Generated checks

```sh
python3 -I -B -m unittest discover -s tests -p test_qualification_audit.py
```

The [fixtures](../tests/test_qualification_audit.py) create tiny
repositories and disposable Python environments containing inert
distribution metadata, including duplicate fallback versions. They run
generated suites, retain a failure and interrupted claim, and test changed
inputs, runtime mismatches, substituted ledgers, stale checkpoints, skipped
coverage, corruption, duplicate credit and mutation under an advisory lock.
Those records cannot establish real release qualification.
