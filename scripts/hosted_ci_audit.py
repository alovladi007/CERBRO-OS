"""Audit exported GitHub Actions run, job and step records against a local CERBRO-OS revision."""
from collections import Counter
from datetime import datetime
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import stat
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import qualification_snapshot as snapshot

REPO = "alovladi007/CERBRO-OS"
SCHEMA = "cerebro-hosted-ci-audit-v1"
CI = ".github/workflows/ci.yml"
RESEARCH = ".github/workflows/approved-bids-pilot.yml"
TWIN = ".github/workflows/twin-qualification.yml"
AWS = ".github/workflows/aws-template.yml"
# Fail closed when a workflow changes, even if all displayed names stay the same.
WORKFLOWS = {
    CI: ("CI", "ffaeb14b9e2e24a353106670f5dbdf8dad4fddd07270b0d6f9555b49b1e2d346"),
    RESEARCH: ("Research pipeline tests", "1ce31674b56aaa0fde3c0d7d8347fe3f885421efa39c567b1e4169016d9ebff3"),
    TWIN: ("Twin qualification", "e824f0a8a2ecc42f828d37539e06e3fd48ef1be635660fc86fa2228c11684dc8"),
    AWS: ("AWS template validation", "87c22195bc0d21a37bbf819751e23afb8dc4518465a7cfe7a98092778c0f6f6f"),
}
NODE = ("Run actions/checkout@v4", "Run actions/setup-node@v4")
PYTHON = NODE + ("Run actions/setup-python@v5",)
MATRIX = NODE + ("Run npm ci --ignore-scripts", "Run npm run check", "Run npm run check:hosts", "Run npm test")
# GitHub can shorten the display names of long unnamed package installation steps.
JOBS = {
    CI: {
        "test (20)": MATRIX,
        "test (22)": MATRIX,
        "Disposable PostgreSQL fixtures": PYTHON + (
            "Install the locked driver and the empty-input worker runtime",
            "Require the runner's matching PostgreSQL server and client tools",
            "Run generated account, recovery and replay cases without skips"),
    },
    RESEARCH: {
        "synthetic-regression": PYTHON + ("Run python -m pip install numpy==2.2.6 *",
            "Python regression and cross-language comparisons", "Run python -m compileall -q scripts"),
        "encoder-recovery": PYTHON + ("Run python -m pip install numpy==2.3.5 *",
            "Run python -m pip install torch==2.8.0 *", "Pinned CPU encoder and recovery tests"),
    },
    TWIN: {"bench": PYTHON + ("Check test discovery and package coverage",
        "Verify generated preloads and worker digests", "Twin and replay unit tests",
        "Run python -m pip install playwright==1.56.0 numpy==2.2.6",
        "Run python -m playwright install --with-deps chromium", "Serial Chromium checks without external recordings")},
    AWS: {"validate": ("Run actions/checkout@v4", "Run hashicorp/setup-terraform@v3",
        "Run terraform init -backend=false -input=false", "Run terraform validate -no-color")},
}
LIMIT = 8 * 1024**2
SHA = re.compile("[a-f0-9]{40}")
STATUSES = {"completed", "queued", "waiting", "requested", "pending", "in_progress"}
RESULTS = {"success", "failure", "timed_out", "cancelled", "neutral", "skipped", "stale",
           "action_required", "startup_failure"}
RUN_FIELDS = ("id", "workflow_id", "run_number", "run_attempt", "status", "conclusion", "updated_at")


class Hold(Exception):
    pass


def require(ok, reason):
    if not ok:
        raise Hold(reason)


def number(n):
    return type(n) is int and 0 < n < 2**63


def load(path, expected):
    """Read a bounded plain export without following links or printing private input."""
    fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and 0 < info.st_size <= LIMIT, "invalid-export")
        raw = stream.read(info.st_size + 1)
        require(len(raw) == info.st_size and sha256(raw).hexdigest() == expected, "export-digest")
    return json.loads(raw.decode(), object_pairs_hook=snapshot.unique, parse_constant=lambda _: snapshot.check(False))


def candidate(root, commit, head):
    """Inspect Git objects only. Never load candidate code or switch the checkout."""
    tree, entries = snapshot.manifest(root, commit)
    paths = {p for p in entries if p.startswith(".github/workflows/") and p.endswith((".yaml", ".yml"))}
    require(paths == set(WORKFLOWS), "workflow-coverage-changed")
    for path, (_, digest) in WORKFLOWS.items():
        raw = snapshot.git(root, "cat-file", "blob", entries[path][0])
        require(sha256(raw).hexdigest() == digest, "workflow-changed")
    base, aws_required = None, False
    if commit != head:
        parents = snapshot.git(root, "rev-list", "--parents", "-n", "1", commit).decode().split()
        require(len(parents) == 3 and parents[0] == commit and parents[-1] == head, "merge-parent")
        base = parents[1]
        # A merge can introduce AWS changes without the PR head being a
        # descendant of the current base. Compare the actual integrated tree.
        def templates(rev):
            return snapshot.git(root, "ls-tree", "-z", rev, "--", "deploy/aws", AWS)
        aws_required = templates(base) != templates(commit)
    inventory = snapshot.snapshot(root, commit)
    require(inventory["identity"]["tree"] == tree and inventory["scannerMatchesCommit"], "scanner-changed")
    return dict(tree=tree, mergeBaseParent=base, awsChanged=aws_required, inventorySha256=inventory["inventorySha256"],
                declaredFiles=inventory["groupFiles"], declaredPython=inventory["pythonMethods"],
                optionalBrowserFiles=inventory["optionalBrowserFiles"])


def timestamp(value):
    require(isinstance(value, str) and re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|\+00:00)", value),
            "invalid-time")
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def result(item):
    status, conclusion = item["status"], item["conclusion"]
    require(status in STATUSES and (conclusion in RESULTS if status == "completed" else conclusion is None),
            "invalid-outcome")
    return conclusion or status


def runs_by_path(runs, *, head, event, branch, pr, base):
    require(type(runs) is list and len(runs) < 100, "run-page-incomplete")
    found, seen, workflows = {}, set(), set()
    for run in runs:
        path = run["path"]
        require(path in JOBS and run["name"] == WORKFLOWS[path][0], "unknown-workflow")
        require(run["head_sha"] == head and run["event"] == event and run["head_branch"] == branch and
                run["repository"]["full_name"] == run["head_repository"]["full_name"] == REPO, "mixed-source")
        require(path == CI or event == "pull_request" or (branch == "main" and path != AWS), "mixed-trigger")
        if event == "pull_request":
            prs = run["pull_requests"]
            require(len(prs) == 1 and number(prs[0]["number"]) and prs[0]["number"] == pr and prs[0]["head"]["sha"] == head and
                    prs[0]["base"]["ref"] == "main" and (base is None or prs[0]["base"]["sha"] == base),
                    "mixed-pull-request")
        require(all(number(run[k]) for k in RUN_FIELDS[:4]), "invalid-run")
        result(run)
        timestamp(run["updated_at"])
        require(path not in found and run["id"] not in seen and run["workflow_id"] not in workflows,
                "ambiguous-run")
        found[path] = run
        seen.add(run["id"])
        workflows.add(run["workflow_id"])
    return found


def job_map(jobs, runs, head, checkout):
    require(type(jobs) is list and len(jobs) <= 16, "job-page-incomplete")
    index, seen, found = {run["id"]: path for path, run in runs.items()}, set(), {}
    for job in jobs:
        require(number(job["id"]) and number(job["run_id"]) and job["run_id"] in index, "unknown-run")
        path, name = index[job["run_id"]], job["name"]
        run = runs[path]
        require(name in JOBS[path] and job["id"] not in seen and (path, name) not in found, "ambiguous-job")
        require(number(job["run_attempt"]) and job["run_attempt"] == run["run_attempt"], "stale-attempt")
        require(job["head_sha"] in {head, checkout} and job.get("workflow_name", run["name"]) == run["name"]
                and job.get("head_branch", run["head_branch"]) == run["head_branch"], "mixed-job")
        seen.add(job["id"])
        found[path, name] = job
    return found


def checked_out(lines):
    """Accept the two adjacent lines printed by the checkout action, without persisting full logs."""
    require(isinstance(lines, str) and len(lines) <= 1024, "checkout-record")
    clean = [re.sub(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z +", "", s)
             for s in lines.splitlines()]
    require(len(clean) == 2 and re.fullmatch(r"\[command\](?:/usr/bin/)?git log -1 --format=%H", clean[0])
            and SHA.fullmatch(clean[1]), "checkout-record")
    return clean[1]


def step_status(job, expected):
    steps = job.get("steps") or []
    require(type(steps) is list and len(steps) <= 64, "invalid-steps")
    previous, index, issues = 0, 0, []
    for step in steps:
        require(number(step["number"]) and step["number"] > previous, "step-order")
        previous = step["number"]
        name = step["name"]
        outcome = result(step)
        if name in {"Set up job", "Complete job"} or name.startswith("Post "):
            if outcome not in {"success", "skipped"}:
                issues.append(outcome)
            continue
        if index >= len(expected):
            return "unexpected-step"
        key = expected[index]
        if not (name.startswith(key[:-1]) if key.endswith("*") else name == key):
            return "step-list-mismatch"
        if outcome != "success":
            issues.append(outcome)
        elif timestamp(step["started_at"]) > timestamp(step["completed_at"]):
            return "invalid-time"
        index += 1
    if issues:
        return issues[0]
    return "success" if index == len(expected) else "incomplete-steps"


def audit(data, *, head, event, branch, checkout, pr, catalog):
    require(set(data) in ({"workflow_runs", "confirmed_runs", "jobs"},
                          {"workflow_runs", "confirmed_runs", "jobs", "checkouts"}), "invalid-export")
    identity = dict(head=head, event=event, branch=branch, pr=pr, base=catalog["mergeBaseParent"])
    before = runs_by_path(data["workflow_runs"], **identity)
    after = runs_by_path(data["confirmed_runs"], **identity)
    require({k: [r[x] for x in RUN_FIELDS] for k, r in before.items()} ==
            {k: [r[x] for x in RUN_FIELDS] for k, r in after.items()}, "run-changed")
    jobs = job_map(data["jobs"], before, head, checkout)
    checkouts = data.get("checkouts", {})
    require(type(checkouts) is dict and set(checkouts) <= {str(j["id"]) for j in jobs.values()}, "unknown-checkout")
    require(all(checked_out(lines) == checkout for lines in checkouts.values()), "mixed-checkout")
    rows = []
    for path, specs in JOBS.items():
        # AWS is a path-filtered template check, separate from the six routine test jobs.
        if path == AWS and path not in before and not catalog["awsChanged"]:
            continue
        run = before.get(path)
        excluded = event == "push" and branch != "main" and path != CI
        for name, expected in specs.items():
            job = jobs.get((path, name))
            reason = "outside-trigger" if excluded else "run-absent" if not run else "job-absent"
            row = dict(workflow=path, job=name, runId=run["id"] if run else None,
                       attempt=run["run_attempt"] if run else None, runResult=result(run) if run else None,
                       jobId=None, jobResult=None, steps=None, assessment=reason)
            if job:
                outcome = result(job)
                row.update(jobId=job["id"], jobResult=outcome, steps=step_status(job, expected))
                if outcome != "success":
                    row["assessment"] = outcome
                elif timestamp(job["started_at"]) > timestamp(job["completed_at"]):
                    row["assessment"] = "invalid-time"
                elif row["steps"] != "success":
                    row["assessment"] = row["steps"]
                elif row["runResult"] != "success":
                    row["assessment"] = "run-unconfirmed"
                elif (event == "pull_request" or checkouts) and str(job["id"]) not in checkouts:
                    row["assessment"] = "checkout-unconfirmed"
                elif event == "pull_request" and not catalog["mergeBaseParent"]:
                    row["assessment"] = "merge-unconfirmed"
                else:
                    row["assessment"] = "verified"
            rows.append(row)
    counts = Counter(row["assessment"] for row in rows)
    ok = counts["verified"] == len(rows)
    return dict(status="complete" if ok else "hold", routineJobs=6, requiredJobs=len(rows),
                awsTemplateObserved=AWS in before, assessments=dict(counts), jobs=rows,
                checkoutEvidence="checkout-log" if checkouts else
                "push-event" if event == "push" and before else "absent")


def main(args=None):
    parser = snapshot.Parser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--commit", required=True, help="Full expected GitHub head commit")
    parser.add_argument("--event", required=True, choices=("pull_request", "push"))
    parser.add_argument("--branch", required=True, help="Expected source branch")
    parser.add_argument("--pull-request", type=int)
    parser.add_argument("--checkout", help="Expected local two-parent merge commit for a pull request")
    parser.add_argument("--evidence", required=True, type=Path)
    parser.add_argument("--sha256", required=True, help="Independently recorded digest of the evidence file")
    report = dict(schema=SCHEMA, releaseApproved=False, testsRerun=0)
    try:
        opts = parser.parse_args(args)
        checkout = opts.checkout or opts.commit
        require(SHA.fullmatch(opts.commit) and SHA.fullmatch(checkout) and opts.branch and
                (number(opts.pull_request) if opts.event == "pull_request" else
                 opts.pull_request is None and opts.checkout is None), "arguments")
        data = load(opts.evidence, opts.sha256)
        catalog = candidate(HERE.parent, checkout, opts.commit)
        result_summary = audit(data, head=opts.commit, event=opts.event, branch=opts.branch, checkout=checkout,
                               pr=opts.pull_request, catalog=catalog)
        report.update(result_summary, head=opts.commit, event=opts.event, pullRequest=opts.pull_request,
                      candidate=checkout, staticInventory=catalog, evidenceSha256=opts.sha256,
                      auditorSha256=sha256(Path(__file__).read_bytes()).hexdigest())
    except Hold as exc:
        report.update(status="hold", reason=str(exc))
    except (Exception, KeyboardInterrupt):
        report.update(status="hold", reason="invalid-export-or-source")
    report["summarySha256"] = snapshot.digest(report)
    print(json.dumps(report, sort_keys=True, indent=2, allow_nan=False))
    return 0 if report["status"] == "complete" else 1


if __name__ == "__main__":
    sys.exit(main())
