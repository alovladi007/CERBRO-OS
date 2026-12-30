# Check hosted tests for one revision

Use [hosted_ci_audit.py](../scripts/hosted_ci_audit.py) to check a private export of GitHub Actions metadata against the exact candidate in the local Git object store. The script reads local files only. It never starts a job, retries a run, accesses a credential, changes the checkout or grants release approval.

The six routine jobs cover Node 20, Node 22, disposable PostgreSQL, Python regression, CPU encoder recovery and serial Chromium. The [workflows](../.github/workflows) run the complete set on pull requests and pushes to `main`. A feature branch push runs only the first three jobs. A passing branch push alone will leave this comparison on hold. The AWS template check is required when observed or when the reviewed merge changes the AWS directory or its workflow.

## Gather one consistent export

Choose the full 40-character **head commit**, source branch and event independently. Use one event in `alovladi007/CERBRO-OS`. Keep the private JSON and any raw logs outside the checkout. GitHub records can contain names, messages, URLs and identifiers.

1. Read the repository's workflow runs filtered by the head SHA and event. Retain the entire `workflow_runs` array. Use the same source branch throughout. The checker refuses ambiguous runs of one workflow, forked sources and pages with 100 entries.
2. For each run ID, read its latest attempt's complete jobs list. Flatten the `jobs` arrays without filtering. Include the original `steps` in each job, fetching that job's step records separately if necessary. Never fill a missing job with a job from a different attempt.
3. For a pull request, record the exact checkout for every job. In each job's checkout action log retain the adjacent `[command]/usr/bin/git log -1 --format=%H` line and its following full SHA line. Keep the original newline between them. Timestamp prefixes are supported. Preserve only this excerpt in the export. The GitHub head SHA can differ from the commit tested by a pull request.
4. Read the same filtered workflow runs again and retain the resulting `workflow_runs` array as `confirmed_runs`. A run ID, attempt, status, conclusion or update time change requires a fresh export.
5. Write one UTF-8 JSON object of at most 8 MiB. Use the following fields. Retain its SHA-256 separately in the operator record, together with the observed head, event, branch, time and any pull request and merge IDs.

| Field | Content |
| --- | --- |
| `workflow_runs` | Initial array of GitHub workflow run objects |
| `jobs` | Flat array of all returned GitHub job objects, each including steps |
| `confirmed_runs` | Second array of workflow run objects |
| `checkouts` | Object keyed by decimal job ID strings, each value the two-line checkout excerpt. Optional for a push. If supplied for one successful job it must cover all successful jobs. |

An empty array records an observation with no returned runs or jobs. Keep it empty. Never substitute results from another event, branch or earlier run. Recollect an export when the pull request or its base moves or when a job reruns. A historical export can test consistency at capture time only. Its digest detects changes against the external record but cannot authenticate GitHub or prove that the export was complete or current.

## Run the comparison

From a trusted tool checkout with the full candidate Git objects, check a push using the independently recorded values.

```sh
python3 -I -B scripts/hosted_ci_audit.py \
  --event push --branch "$BRANCH" --commit "$HEAD_COMMIT" \
  --evidence "$PRIVATE/hosted.json" --sha256 "$EXPORT_SHA256"
```

For a pull request to `main`, use its number and the exact **tested merge commit**. The first parent must match the pull request base and the second must match the head. Preserve that local Git object while it is available. If it is absent, the reviewer cannot verify the tested tree. With only the head object and no checkout excerpts the tool can still report job outcomes, but it withholds full credit.

```sh
python3 -I -B scripts/hosted_ci_audit.py \
  --event pull_request --branch "$BRANCH" --commit "$HEAD_COMMIT" \
  --pull-request "$PR_NUMBER" --checkout "$TESTED_MERGE" \
  --evidence "$PRIVATE/hosted.json" --sha256 "$EXPORT_SHA256"
```

## Read the result

Exit 0 and `status=complete` require every applicable job and every expected workflow step to have succeeded in the same reviewed event. Push evidence defaults to the event head under the reviewed checkout configuration. Pull request evidence additionally requires the checkout excerpts. The report includes run and job IDs, attempt numbers, step assessments, the candidate tree, the [static inventory](QUALIFICATION-SNAPSHOTS.md) fingerprint and the original export digest.

Exit 1 and `status=hold` mean the comparison is incomplete or inconsistent. No partial combination qualifies.

| Observation | Meaning |
| --- | --- |
| `outside-trigger` | This event cannot run the workflow. |
| `run-absent` or `job-absent` | No corresponding record was returned. Check the event and the run conclusion. Lack of a record does not establish a test failure. |
| `queued`, `in_progress`, `skipped`, `failure` or `cancelled` | Review the reported run, job and step separately. A startup failure can leave no steps at all. |
| `step-list-mismatch` or `incomplete-steps` | Check the original step summaries. A green job alone cannot qualify a missing test step. |
| `merge-unconfirmed` or `checkout-unconfirmed` | Supply the reviewed merge and all checkout observations. |
| `stale-attempt`, `run-changed`, `mixed-source` or `mixed-checkout` | Obtain a consistent fresh export. |
| `workflow-changed`, `workflow-coverage-changed` or `scanner-changed` | Review the new triggers, step names and test discovery code before updating the auditor. |

`staticInventory` reports declarations. The checker does not derive individual test counts, permitted skips or scientific results from job colors. Data-dependent Python checks, optional browser paths, a real recording, complete model inference, rollback and institutional acceptance require separate evidence. Compare the [local Python](QUALIFICATION-AUDIT.md), [browser](BROWSER-QUALIFICATION-AUDIT.md) and [private-input](PRIVATE-QUALIFICATION.md) records for the same revision. Do not add overlapping test counts.

The offline control tests use generated records and check workflow drift, mixed attempts, missing jobs, failed steps, wrong revisions, privacy and checkout handling.

```sh
python3 -I -B -m unittest discover -s tests -p test_hosted_ci_audit.py
```
