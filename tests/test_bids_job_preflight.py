"""Small generated Git and custody records. No observations, real approvals or deployment credentials."""
from contextlib import redirect_stdout, redirect_stderr
from dataclasses import replace
import datetime as dt
from hashlib import sha256
from io import StringIO
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import bids_job_preflight as jobs
import test_corpus_lifecycle as fixture


class Preflight(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.queue, self.dataset = self.root/"private", self.root/"generated"
        for folder in (self.queue, self.dataset):
            folder.mkdir(mode=0o700)
        self.validator = self.root/"generated-executable"
        self.validator.write_bytes(b"synthetic bytes, never run")
        self.validator.chmod(0o700)
        self.binary = sha256(self.validator.read_bytes()).hexdigest()
        self.j = fixture.Custody()
        self.j.setUp()
        self.addCleanup(self.j.doCleanups)
        self.j.policy.update(validatorSha256=self.binary)
        self.j.pin = fixture.put(self.j.root, self.j.policy, "policy.json")
        self.key = self.j.source()
        self.now = jobs.utc().replace(microsecond=0)
        self.method = jobs.method_sha256()
        self.job = dict(schema=jobs.REQUEST, plane="commercial", purpose="local-processing", partition="all",
                        method="cerbro-bids-descriptive-v2", custodian="test-store", maxAttempts=2,
                        queuedUTC=self.when(-20), expiresUTC=self.when(600), policySha256=self.j.pin,
                        journalHeadSha256=self.j.tip, sourceEventSha256=self.j.tip, manifestSha256=self.key,
                        methodSha256=self.method, validatorExecutableSha256=self.binary, maxFiles=2, maxBytes=5000)
        self.enterContext(patch.dict(os.environ, {"PATH":os.defpath, "HOME":str(self.root), "GIT_OPTIONAL_LOCKS":"0",
            "GIT_CONFIG_GLOBAL":os.devnull, "GIT_CONFIG_NOSYSTEM":"1", "GIT_TERMINAL_PROMPT":"0",
            "CEREBRO_DEPLOYMENT_PLANE":"commercial"}, clear=True))

    def when(self, delta):
        return (self.now+dt.timedelta(seconds=delta)).strftime("%Y-%m-%dT%H:%M:%SZ")

    def pins(self, **changes):
        job = dict(self.job, journalHeadSha256=self.j.tip)
        job.update(changes)
        return jobs.Pins(self.j.pin, self.j.tip, fixture.put(self.queue, job))

    def check_job(self, pins, attempt=1):
        result = jobs.preflight(self.j.root, self.queue, self.dataset, self.validator, pins, attempt)
        self.assertFalse(result["accessGranted"] or result["processingStarted"])
        self.assertIsNone(result["actualCost"])
        self.assertFalse(any(s in json.dumps(result) for s in (
            str(self.root), self.j.pin, self.j.tip, self.method, self.binary, pins.request,
            "test-store", "test-review", "sub-generated", "ds000", "private-marker")))
        return result

    def receipt(self, pins, attempt=1):
        return self.queue/jobs.name_for(pins.request, attempt)

    def events(self, pins, attempt=1):
        return [json.loads(line) for line in self.receipt(pins, attempt).read_text().splitlines()]

    def git(self, *args):
        return subprocess.check_output(["git", "-C", str(self.dataset), *args], stderr=subprocess.DEVNULL).decode().strip()

    def snapshot(self):
        path = self.dataset/"sub-generated"/"eeg"/"sub-generated_eeg.edf"
        path.parent.mkdir(parents=True)
        path.write_bytes(b"unparsed opaque synthetic fixture"*40)
        (self.dataset/"dataset_description.json").write_text(json.dumps(
            {"Name":"Generated", "License":"CC0", "DatasetType":"raw", "BIDSVersion":"1.8.0"}))
        self.git("init", "-q")
        self.git("add", ".")
        self.git("-c", "user.name=Generated", "-c", "user.email=local@example.invalid", "commit", "-qm", "fixture")
        self.git("tag", "1.0.0")
        commit = self.git("rev-parse", "HEAD")
        # Independently construct the exact inventory of one opaque file.
        content = sha256(sha256(path.read_bytes()).hexdigest().encode()).hexdigest()
        self.j.manifest.update(commit=commit, files=1, bytes=path.stat().st_size, contentSetSha256=content)
        self.j.review["commit"] = commit
        for name in (self.key, self.j.entries[0]["body"]["reviewSha256"]):
            (self.j.root/name).unlink()
        self.j.entries.clear()
        self.j.tip = jobs.ZERO
        self.key = fixture.put(self.j.root, self.j.manifest)
        self.j.event("source", accession=self.j.manifest["accession"], version="1.0.0", commit=commit, modality="eeg",
                     manifestSha256=self.key, reviewSha256=fixture.put(self.j.root, self.j.review),
                     retainThrough=fixture.date(2))
        self.job.update(sourceEventSha256=self.j.tip, manifestSha256=self.key)
        return path

    def test_real_git_inventory_receipt_precedes_checkout_and_no_validator_or_analysis(self):
        path = self.snapshot()
        pins = self.pins()
        original = jobs.intake.build_manifest
        seen = []

        def observe(*args, **kwargs):
            seen.extend(row["event"] for row in self.events(pins))
            return original(*args, **kwargs)

        with patch.object(jobs.intake, "build_manifest", side_effect=observe), \
                patch.object(jobs.release, "check_validator") as validate, patch.object(jobs.release, "run_pipeline") as run:
            result = self.check_job(pins)
        self.assertEqual(result["status"], "matched", result)
        self.assertTrue(result["checkoutAccessPossible"] and result["receiptComplete"])
        self.assertGreaterEqual(result["queueWaitMs"], 20000)
        self.assertFalse(result["retry"])
        self.assertEqual(seen, ["start", "checkout"])
        self.assertEqual(stat.S_IMODE(self.receipt(pins).stat().st_mode), 0o600)
        self.assertEqual(self.events(pins)[-1]["status"], "matched")
        validate.assert_not_called()
        run.assert_not_called()
        for field in ("wallMs", "processCpuMs", "childrenCpuMs"):
            self.assertGreaterEqual(result[field], 0)
        self.git("update-index", "--assume-unchanged", str(path.relative_to(self.dataset)))
        path.write_bytes(b"z"*path.stat().st_size)
        self.assertEqual(self.check_job(self.pins(maxAttempts=1))["reason"], "inventory-failed")

    def test_operator_pins_and_role_scope_before_opening_checkout(self):
        for changes, reason in (
            (dict(plane="research"), "invalid-request"), (dict(purpose="training"), "invalid-request"),
            (dict(benchmark=True), "invalid-request"), (dict(partition="test"), "invalid-request"),
            (dict(maxBytes=True), "invalid-request"), (dict(maxFiles=1), "custody-blocked"),
            (dict(maxBytes=4999), "custody-blocked"), (dict(maxAttempts=20), "invalid-request"),
            (dict(custodian="test-review"), "custody-blocked"), (dict(validatorExecutableSha256="a"*64), "custody-blocked"),
            (dict(manifestSha256="e"*64), "custody-blocked"), (dict(sourceEventSha256="e"*64), "custody-blocked"),
            (dict(journalHeadSha256="f"*64), "custody-blocked"), (dict(policySha256="e"*64), "custody-blocked"),
            (dict(methodSha256="a"*64), "method-changed"), (dict(queuedUTC=self.when(60)), "outside-window"),
            (dict(expiresUTC=self.when(-1)), "outside-window"), (dict(expiresUTC=self.when(86400)), "invalid-request")):
            with self.subTest(changes=changes), patch.object(jobs.intake, "build_manifest") as read:
                result = self.check_job(self.pins(**changes))
                self.assertEqual(result["reason"], reason)
                self.assertFalse(result["checkoutAccessPossible"])
                read.assert_not_called()

    def test_signed_holds_and_withdrawals_block_all_versions_before_read(self):
        queued = self.pins()
        other = self.j.source(version="2.0.0")
        self.j.event("withdraw", target=other)
        with patch.object(jobs.intake, "build_manifest") as read, patch.object(jobs.custody, "source") as source:
            for pins in (queued, self.pins()):
                self.assertEqual(self.check_job(pins)["reason"], "custody-blocked")
            read.assert_not_called()
            source.assert_not_called()

    def test_expired_review_hold_broken_signature_and_policy_mismatch(self):
        expired = self.j.source(number=2, expires=-1)
        pins = self.pins(manifestSha256=expired, sourceEventSha256=self.j.tip)
        with patch.object(jobs.intake, "build_manifest") as read:
            self.assertEqual(self.check_job(pins)["reason"], "custody-blocked")
            self.j.event("hold", target=self.key)
            self.assertEqual(self.check_job(self.pins())["reason"], "custody-blocked")
            self.j.entries[0]["signature"] = "00"*64
            fixture.put(self.j.root, self.j.entries, "journal.json")
            self.assertEqual(self.check_job(self.pins(maxAttempts=1))["reason"], "custody-blocked")
            read.assert_not_called()

    def test_wrong_plane_no_checkout_and_no_unrelated_derivative_reads(self):
        self.j.store([self.key], b"private-marker")
        with patch.object(jobs.custody, "stored") as unrelated, patch.object(jobs.intake, "build_manifest") as read:
            with patch.dict(os.environ, {"CEREBRO_DEPLOYMENT_PLANE":"research"}):
                self.assertEqual(self.check_job(self.pins())["reason"], "custody-blocked")
            self.validator.write_bytes(b"different")
            self.assertEqual(self.check_job(self.pins(maxAttempts=1))["reason"], "validator-mismatch")
            unrelated.assert_not_called()
            read.assert_not_called()

    def test_cancellation_early_late_and_control_replacement(self):
        (self.dataset/".git").mkdir()
        early = self.pins()
        (self.queue/(early.request+".cancel")).symlink_to(self.root/"absent")
        with patch.object(jobs.intake, "build_manifest") as read:
            self.assertEqual(self.check_job(early)["status"], "cancelled")
            read.assert_not_called()
        for offset, change in enumerate(("cancel", "request", "validator", "receipt", "journal")):
            pins = self.pins(expiresUTC=self.when(1000 + offset))
            self.validator.write_bytes(b"synthetic bytes, never run")

            def drift(*args, **kwargs):
                if change == "cancel":
                    (self.queue/(pins.request+".cancel")).touch()
                elif change == "request":
                    (self.queue/pins.request).unlink()
                elif change == "validator":
                    self.validator.write_bytes(b"changed")
                elif change == "receipt":
                    self.receipt(pins).write_bytes(b"changed")
                else:
                    self.j.event("hold", target=self.key)
                return dict(self.j.manifest)

            with self.subTest(change=change), patch.object(jobs.intake, "build_manifest", side_effect=drift):
                result = self.check_job(pins)
                self.assertTrue(result["checkoutAccessPossible"])
                expected = {"cancel":"cancelled", "receipt":"receipt-failed"}.get(change, "controls-changed")
                self.assertEqual(result["reason"], expected)
                self.assertNotEqual(result["status"], "matched")

    def test_duplicate_attempts_and_invalid_retries_cannot_overwrite(self):
        self.snapshot()
        pins = self.pins()
        with patch.object(jobs.intake, "build_manifest", side_effect=OSError("private-marker")):
            self.assertEqual(self.check_job(pins)["reason"], "inventory-failed")
        original = self.receipt(pins).read_bytes()
        tip = sha256(original).hexdigest()
        for attempt, previous in ((1,jobs.ZERO),(2,jobs.ZERO),(2,"e"*64),(3,tip)):
            self.assertFalse(self.check_job(replace(pins,previous=previous), attempt)["attemptStarted"])
        self.assertEqual(self.receipt(pins).read_bytes(), original)
        retry = self.check_job(replace(pins, previous=tip), 2)
        self.assertTrue(retry["retry"])
        self.assertIsNone(retry["queueWaitMs"])
        self.assertEqual(retry["status"], "matched")
        self.assertEqual(self.events(pins,2)[0]["previousSha256"], tip)

    def test_success_interruption_and_missing_terminal_block_retries(self):
        (self.dataset/".git").mkdir()
        for number, status in enumerate(("matched","interrupted","refused")):
            pins = self.pins(expiresUTC=self.when(1500+number))
            with patch.object(jobs.intake, "build_manifest", return_value=self.j.manifest,
                              side_effect=KeyboardInterrupt if number==1 else None):
                if number==2:
                    self.validator.write_bytes(b"bad")
                result = self.check_job(pins)
            self.assertEqual(result["status"], status)
            path = self.receipt(pins)
            if number==2:
                path.write_bytes(path.read_bytes().splitlines(keepends=True)[0])
            retry = self.check_job(replace(pins, previous=sha256(path.read_bytes()).hexdigest()), 2)
            self.assertEqual(retry["reason"], "attempt-conflict")
            self.assertFalse(retry["attemptStarted"])

    def test_receipt_write_failure_and_unsafe_storage_deny_raw_reads(self):
        pins = self.pins()
        with patch.object(jobs.intake, "build_manifest") as read:
            self.queue.chmod(0o755)
            self.assertFalse(self.check_job(pins)["attemptStarted"])
            self.queue.chmod(0o700)
            with patch.object(jobs.os, "fsync", side_effect=OSError("private-marker")):
                result = self.check_job(pins)
            self.assertEqual(result["reason"], "receipt-failed")
            self.assertFalse(result["receiptComplete"])
            self.assertTrue(self.receipt(pins).is_file())
            read.assert_not_called()

    def test_disagreement_and_invalid_cli_are_anonymous(self):
        pins = self.pins()
        (self.dataset/".git").mkdir()
        argv = [str(self.j.root), str(self.queue), str(self.dataset), str(self.validator),
                "--policy-sha256", pins.policy, "--head-sha256", pins.head, "--request-sha256", pins.request]
        out, err = StringIO(), StringIO()
        with redirect_stdout(out), redirect_stderr(err), patch.object(jobs.intake, "build_manifest", return_value={}):
            self.assertEqual(jobs.main(argv), 1)
            with self.assertRaises(SystemExit):
                jobs.main(argv+["--private-marker"])
        self.assertEqual(json.loads(out.getvalue())["reason"], "inventory-mismatch")
        for private in (str(self.root), str(self.j.root), "private-marker", pins.request, self.binary, self.method):
            self.assertNotIn(private, out.getvalue()+err.getvalue())

    def test_one_clean_cli_process_with_generated_inputs(self):
        self.snapshot()
        pins = self.pins()
        args = [sys.executable, "-I", "-B", str(jobs.HERE/"bids_job_preflight.py"),
                str(self.j.root), str(self.queue), str(self.dataset), str(self.validator),
                "--policy-sha256", pins.policy, "--head-sha256", pins.head, "--request-sha256", pins.request]
        process = subprocess.run(args, capture_output=True, text=True, timeout=45,
                                 env={"CEREBRO_DEPLOYMENT_PLANE":"commercial"})
        self.assertEqual(process.returncode, 0)
        self.assertEqual(process.stderr, "")
        self.assertEqual(json.loads(process.stdout)["status"], "matched")
        self.assertNotIn(pins.request, process.stdout)
        self.assertEqual([e["event"] for e in self.events(pins)], ["start", "checkout", "finish"])

    def test_unsafe_attempt_file_or_malformed_request_has_no_write(self):
        pins = self.pins()
        external = self.root/"untouched"
        external.write_text("private-marker")
        self.receipt(pins).symlink_to(external)
        with patch.object(jobs.intake, "build_manifest") as read:
            self.assertFalse(self.check_job(pins)["attemptStarted"])
            self.assertEqual(external.read_text(), "private-marker")
            broken = fixture.put(self.queue, b'{"id":0,"id":1}')
            malformed = replace(pins, request=broken)
            self.assertEqual(self.check_job(malformed)["reason"], "invalid-request")
            self.assertFalse(self.receipt(malformed).exists())
            read.assert_not_called()
