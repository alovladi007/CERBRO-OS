"""Local, generated GitHub Actions metadata. The fixtures are never remote execution evidence."""
from contextlib import redirect_stdout
from copy import deepcopy
from hashlib import sha256
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import hosted_ci_audit as ci

HEAD, MERGE, BASE = "a"*40, "b"*40, "c"*40
TIME = "2026-12-30T03:00:00Z"
PRIVATE = "ignored-candidate-text"


def fixture(pr=False, branch="main", aws=False):
    runs, jobs, checkouts = [], [], {}
    args = dict(head=HEAD, event="pull_request" if pr else "push", branch=branch, checkout=MERGE if pr else HEAD,
                pr=27 if pr else None, catalog=dict(mergeBaseParent=BASE if pr else None, awsChanged=aws))
    done = dict(status="completed", conclusion="success", started_at=TIME, completed_at=TIME)
    for i, (path, spec) in enumerate(ci.JOBS.items(), 1):
        if path == ci.AWS and not aws or not pr and branch != "main" and path != ci.CI:
            continue
        run = dict(id=i, name=ci.WORKFLOWS[path][0], path=path, head_sha=HEAD, event=args["event"],
                   repository={"full_name":ci.REPO}, head_repository={"full_name":ci.REPO},
                   workflow_id=100+i, run_number=10, run_attempt=2, head_branch=branch, updated_at=TIME,
                   display_title=PRIVATE, **done)
        if pr:
            run["pull_requests"] = [dict(number=27, head=dict(sha=HEAD), base=dict(ref="main", sha=BASE))]
        runs.append(run)
        for name, markers in spec.items():
            names = ["Set up job", *markers, "Post Run actions/checkout@v4", "Complete job"]
            steps = [dict(number=k, name=step.replace("*", "other-arguments"), **done)
                     for k, step in enumerate(names, 1)]
            job = dict(id=len(jobs)+300, name=name, run_id=i, run_attempt=2, head_sha=HEAD, head_branch=branch,
                       workflow_name=run["name"], steps=steps, **done)
            jobs.append(job)
            if pr:
                checkouts[str(job["id"])] = f"{TIME} [command]/usr/bin/git log -1 --format=%H\n{TIME} {MERGE}\n"
    return dict(workflow_runs=runs, jobs=jobs, confirmed_runs=deepcopy(runs), checkouts=checkouts), args


class HostedCI(unittest.TestCase):
    def test_fixed_candidate_push_matrix_including_postgres_and_serial_browser(self):
        data, args = fixture()
        result = ci.audit(data, **args)
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["assessments"], {"verified":6})
        self.assertEqual(result["checkoutEvidence"], "push-event")
        self.assertFalse(result["awsTemplateObserved"])
        data["jobs"].reverse()
        data["confirmed_runs"].reverse()
        self.assertEqual(result, ci.audit(data, **args))
        self.assertNotIn(PRIVATE, json.dumps(result))

    def test_branch_push_does_not_cover_the_other_two_workflows(self):
        data, args = fixture(branch="research/fixture")
        result = ci.audit(data, **args)
        self.assertEqual(result["status"], "hold")
        self.assertEqual(result["assessments"], {"verified":3, "outside-trigger":3})
        data["jobs"] = []
        for runs in (data["workflow_runs"], data["confirmed_runs"]):
            runs[0]["conclusion"] = "startup_failure"
        result = ci.audit(data, **args)
        self.assertEqual(result["assessments"], {"job-absent":3, "outside-trigger":3})
        self.assertEqual(result["jobs"][0]["runResult"], "startup_failure")

    def test_pull_request_requires_one_merge_and_one_checkout_observation_per_job(self):
        data, args = fixture(True, "research/fixture", aws=True)
        result = ci.audit(data, **args)
        self.assertEqual(result["status"], "complete")
        self.assertEqual(result["assessments"], {"verified":7})
        del data["checkouts"]["301"]
        self.assertEqual(ci.audit(data, **args)["assessments"], {"verified":6, "checkout-unconfirmed":1})
        data["checkouts"]["300"] = data["checkouts"]["300"].replace(MERGE, HEAD)
        with self.assertRaisesRegex(ci.Hold, "mixed-checkout"):
            ci.audit(data, **args)
        data, args = fixture(True, "research/fixture")
        args["catalog"]["awsChanged"] = True
        self.assertEqual(ci.audit(data, **args)["assessments"], {"verified":6, "run-absent":1})
        data["workflow_runs"][0]["pull_requests"][0]["base"]["sha"] = HEAD
        with self.assertRaisesRegex(ci.Hold, "mixed-pull-request"):
            ci.audit(data, **args)

    def test_refuses_cross_revision_cross_repository_old_attempt_or_mixed_event(self):
        edits = (
            ("workflow_runs", "event", "pull_request"), ("workflow_runs", "head_sha", MERGE),
            ("workflow_runs", "head_branch", "other"), ("workflow_runs", "repository", {"full_name":"other"}),
            ("workflow_runs", "head_repository", {"full_name":"other"}), ("workflow_runs", "path", PRIVATE),
            ("confirmed_runs", "id", 9), ("confirmed_runs", "run_attempt", 3),
            ("confirmed_runs", "updated_at", "2026-12-30T03:13:59Z"), ("jobs", "run_attempt", 1),
            ("jobs", "id", True), ("jobs", "run_id", 87), ("jobs", "name", "test (22)"),
            ("jobs", "head_sha", MERGE), ("jobs", "workflow_name", PRIVATE),
        )
        for group, field, value in edits:
            with self.subTest(group=group, field=field):
                data, args = fixture()
                data[group][0][field] = value
                with self.assertRaises(ci.Hold):
                    ci.audit(data, **args)

    def test_missing_duplicate_and_truncated_inputs(self):
        for group in ("workflow_runs", "confirmed_runs", "jobs"):
            data, args = fixture()
            data[group].append(data[group][0])
            with self.assertRaises(ci.Hold):
                ci.audit(data, **args)
        data, args = fixture()
        data["jobs"].pop()
        data["jobs"][0]["steps"].pop(-3)
        data["jobs"][1]["steps"][3]["name"] = PRIVATE
        data["jobs"][2]["steps"][-3]["conclusion"] = "skipped"
        data["jobs"][3].update(status="in_progress", conclusion=None, steps=[])
        data["jobs"][4].update(conclusion="cancelled", steps=[])
        result = ci.audit(data, **args)
        self.assertEqual(result["status"], "hold")
        self.assertEqual(result["assessments"], {"incomplete-steps":1, "step-list-mismatch":1,
                        "skipped":1, "in_progress":1, "cancelled":1, "job-absent":1})
        self.assertNotIn(PRIVATE, json.dumps(result))
        data["jobs"][0]["steps"][1]["number"] = 1
        with self.assertRaisesRegex(ci.Hold, "step-order"):
            ci.audit(data, **args)

    def test_workflow_drift_and_unrelated_merge_fail_before_coverage(self):
        root = Path(__file__).resolve().parents[1]
        entries = {name:(name,) for name in ci.WORKFLOWS}
        def read(_root, command, *args):
            if command == "cat-file":
                return (root/args[-1]).read_bytes()
            return f"{MERGE} {BASE} {BASE}".encode()
        with patch.object(ci.snapshot, "manifest", return_value=("tree", entries)), \
             patch.object(ci.snapshot, "git", side_effect=read):
            with self.assertRaisesRegex(ci.Hold, "merge-parent"):
                ci.candidate(root, MERGE, HEAD)
            entries[ci.RESEARCH] = entries[ci.TWIN]
            with self.assertRaisesRegex(ci.Hold, "workflow-changed"):
                ci.candidate(root, HEAD, HEAD)
            entries[".github/workflows/extra.yml"] = ("other",)
            with self.assertRaisesRegex(ci.Hold, "workflow-coverage-changed"):
                ci.candidate(root, HEAD, HEAD)

    def test_unsafe_duplicate_oversized_and_unanchored_exports(self):
        with TemporaryDirectory() as root:
            p, alias = Path(root)/"evidence", Path(root)/"alias"
            p.write_bytes(b'{"jobs":[],"jobs":[]}')
            with self.assertRaises(ValueError):
                ci.load(p, sha256(p.read_bytes()).hexdigest())
            p.write_bytes(b"{}")
            with self.assertRaisesRegex(ci.Hold, "export-digest"):
                ci.load(p, "a"*64)
            alias.symlink_to(p)
            with self.assertRaises(OSError):
                ci.load(alias, sha256(p.read_bytes()).hexdigest())
            with p.open("wb") as handle:
                handle.truncate(ci.LIMIT+1)
            with self.assertRaisesRegex(ci.Hold, "invalid-export"):
                ci.load(p, "a"*64)

    def test_cli_binds_export_digest_and_does_not_print_arguments_or_credential_fields(self):
        data, args = fixture()
        with TemporaryDirectory() as root, patch.object(ci, "candidate", return_value=args["catalog"]):
            p = Path(root)/"sensitive-path"
            p.write_text(json.dumps(data))
            argv = ["--commit", HEAD, "--event", "push", "--branch", "main", "--evidence", str(p),
                    "--sha256", sha256(p.read_bytes()).hexdigest()]
            for wanted in (0, 1):
                buf = io.StringIO()
                with redirect_stdout(buf):
                    self.assertEqual(ci.main(argv), wanted)
                result = json.loads(buf.getvalue())
                self.assertEqual(result["summarySha256"], ci.snapshot.digest(
                    {k:v for k, v in result.items() if k != "summarySha256"}))
                self.assertEqual(result["status"], "hold" if wanted else "complete")
                self.assertFalse(result["releaseApproved"])
                self.assertEqual(result["testsRerun"], 0)
                self.assertNotIn(PRIVATE, buf.getvalue())
                self.assertNotIn(root, buf.getvalue())
                p.write_text("{}")


if __name__ == "__main__":
    unittest.main()
