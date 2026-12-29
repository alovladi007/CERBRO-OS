"""Disposable fictional records only. Never uses deployment, signing or registry credentials."""
import contextlib
import datetime as dt
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import corpus_lifecycle as c


def date(offset):
    return (dt.date.today() + dt.timedelta(days=offset)).isoformat()


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode("ascii")


def fingerprint(value):
    return sha256(encoded(value)).hexdigest()


def put(root, value, name=None):
    data = value if isinstance(value, bytes) else encoded(value)
    digest = sha256(data).hexdigest()
    path = root / (name or digest)
    path.write_bytes(data)
    path.chmod(0o600)
    return digest


class Custody(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.root.chmod(0o700)
        self.signers = {actor: Ed25519PrivateKey.generate() for actor in ("test-review", "test-store")}
        public = {actor: key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw).hex()
                  for actor, key in self.signers.items()}
        self.policy = dict(schema=c.POLICY, plane="commercial", institution="test-institution",
                           purpose="local-processing", validFrom=date(-10), expiresOn=date(30),
                           validatorSha256="f"*64, reviewers={"test-review": public["test-review"]},
                           custodians={"test-store": public["test-store"]})
        self.pin = put(self.root, self.policy, "policy.json")
        self.entries = []
        self.tip = c.ZERO

    def event(self, action, signer=None, **fields):
        signer = signer or ("test-store" if action == "store" else "test-review")
        body = dict(schema=c.EVENT, policySha256=self.pin, seq=len(self.entries)+1, previous=self.tip,
                    actor=signer, on=date(-5), action=action, **fields)
        entry = {"body": body, "signature": self.signers[signer].sign(encoded(body)).hex()}
        self.entries.append(entry)
        self.tip = fingerprint(entry)
        put(self.root, self.entries, "journal.json")

    def source(self, number=1, version="1.0.0", expires=1, retention=1, incorrect=False):
        accession = "ds000000000000000" + str(number)
        identity = dict(accession=accession, version=version, commit="b"*40)
        self.review = dict(schema="cerebro-openneuro-review-v1", repository="openneuro",
                           sourceUrl=f"https://openneuro.org/datasets/{accession}/versions/{version}",
                           license="CC0-1.0", publicSnapshot=True, privacyCleared=True, commercialUseCleared=True,
                           restrictions="none", purpose="local-processing", processingCleared=True,
                           permittedModalities=["eeg"], reviewer="test-review", reviewedOn=date(-6),
                           expiresOn=date(expires), **identity)
        self.manifest = dict(schema="cerbro-intake-manifest-v1", repository="openneuro",
                             modality="eeg", files=2, bytes=5000, contentSetSha256="c"*64,
                             status="local-inventory-only", bidsValidated=False, **identity)
        if incorrect:
            self.manifest["version"] = "2.0.0"
        key = put(self.root, self.manifest)
        self.event("source", **identity, modality="eeg", manifestSha256=key,
                   reviewSha256=put(self.root, self.review), retainThrough=date(retention))
        return key

    def store(self, parents, data, media="features", expires=1, retention=1):
        key = put(self.root, data)
        self.event("store", parents=parents, media=media, objectSha256=key,
                   bytes=len(data), retainThrough=date(retention))
        if expires is not None:
            self.event("review", target=key, expiresOn=date(expires))
        return key

    def report(self):
        meta = self.manifest
        ds = {key: meta[key] for key in ("accession", "repository", "version", "commit")}
        ds["license"] = "CC0-1.0"
        review = dict(reviewer="test-review", date=self.review["reviewedOn"], expires=self.review["expiresOn"])
        descriptors = {name: dict(mean=1., n=2) for name in c.DESCRIPTORS["eeg"]}
        return dict(schema="cerebro-public-bids-processing-v1", classification="public-reviewed",
                    scope="approved-local-aggregate-only", method="cerbro-bids-descriptive-v2", modality="eeg",
                    dataset=ds, review=review, partition="all", splitManifest=None,
                    validatorExecutableSha256="f"*64, inputFiles=2, inputContentSetSha256="c"*64,
                    resultsSha256="d"*64, aggregateResults=dict(fileCount=2, descriptors=descriptors),
                    limitations=["Synthetic fixture"])

    def inspect(self, target=None):
        return c.inspect(self.root, self.pin, self.tip, target)

    def test_matching_manifest_report_and_joined_artifacts(self):
        a = self.source()
        r = self.store([a], encoded(self.report()), "bids-report")
        b = self.source(2)
        joined = self.store([r, b], b"generated metrics", "aggregate")
        result = self.inspect(joined)
        self.assertEqual(result["decision"], "consistent")
        self.assertEqual(result["held"], 0)
        self.assertEqual(result["objects"], 4)
        self.assertEqual(result["target"], {"decision": "consistent", "reasons": []})
        for word in (a, b, joined, "test-review", "test-institution", "ds000", str(self.root)):
            self.assertNotIn(word, json.dumps(result))

    def test_withdrawal_reaches_every_version_and_shared_descendants_before_opening(self):
        first = self.source()
        another = self.source(2)
        a = self.store([first], b"features")
        b = self.store([another], b"other")
        joined = self.store([a, b], b"joint", "model")
        backup = self.store([joined], b"backup", "backup")
        self.event("withdraw", target=first)
        self.source(version="1.0.1")  # A later addition cannot undo accession withdrawal.
        with patch.object(c, "read_private", wraps=c.read_private) as read:
            result = self.inspect(backup)
        opened = {call.args[1] for call in read.call_args_list}
        self.assertTrue(opened.isdisjoint({first, a, joined, backup}))
        self.assertIn(b, opened)
        self.assertEqual(result["reasons"], {"withdrawn": 2, "upstream-blocked": 3})
        self.assertEqual(self.inspect(b)["target"]["decision"], "consistent")
        self.assertEqual(result["target"]["decision"], "hold")

    def test_expiry_retention_and_review_requirements(self):
        source = self.source(expires=0, retention=0)
        self.source(number=2, expires=-1)
        self.source(number=3, retention=-1)
        held = self.store([source], b"first", expires=None)
        self.store([held], b"second", "model")
        self.store([source], b"third", expires=-1)
        self.store([source], b"fourth", retention=-1)
        self.assertEqual(self.inspect()["reasons"], {
            "source-review-expired": 1, "retention-expired": 2, "upstream-blocked": 1,
            "custody-review-expired": 1, "custody-review-missing": 1})
        self.event("review", target=held, expiresOn=date(0))
        self.assertEqual(self.inspect()["held"], 4)
        self.event("hold", target=held)
        self.assertEqual(self.inspect()["held"], 6)
        self.assertEqual(self.inspect(held)["target"]["reasons"], ["explicit-hold"])

    def test_expired_policy_closes_every_object(self):
        self.policy["expiresOn"] = date(-1)
        self.pin = put(self.root, self.policy, "policy.json")
        a = self.source()
        self.store([a], b"data")
        self.assertEqual(self.inspect()["reasons"], {"policy-expired": 2, "upstream-blocked": 1})

    def test_bad_source_or_report_prevents_dependent_reuse(self):
        bad = self.source(2, incorrect=True)
        self.store([bad], b"data")
        current = self.source()
        for override in [dict(validatorExecutableSha256="e"*64), dict(inputContentSetSha256="a"*64),
                         dict(partition="test"), dict(inputFiles=1), dict(method="unrecognized"),
                         dict(aggregateResults={"fileCount": 2, "descriptors": {"unexpected": [1, 2]}})]:
            self.store([current], encoded(self.report() | override), "bids-report")
        self.assertEqual(self.inspect()["reasons"], {"source-evidence-failed": 1, "upstream-blocked": 1,
                                                     "artifact-check-failed": 6})

    def test_tamper_rollbacks_and_wrong_roles_refused(self):
        a = self.source()
        previous = self.tip
        self.event("withdraw", target=a)
        put(self.root, self.entries[:1], "journal.json")
        with self.assertRaises(ValueError):
            self.inspect()
        self.entries[1]["body"]["action"] = "hold"
        put(self.root, self.entries, "journal.json")
        with self.assertRaises(InvalidSignature):
            c.inspect(self.root, self.pin, fingerprint(self.entries[1]))
        self.entries = self.entries[:1]
        self.tip = previous
        self.event("withdraw", "test-store", target=a)
        with self.assertRaises(ValueError):
            self.inspect()

    def test_policy_anchor_and_isolation(self):
        self.source()
        with patch.dict(os.environ, {"CEREBRO_DEPLOYMENT_PLANE": "research"}):
            with self.assertRaises(ValueError):
                self.inspect()
        for edit in [{"plane": "research"}, {"institution": "different"},
                     {"custodians": {"other": self.policy["reviewers"]["test-review"]}}]:
            replacement = put(self.root, self.policy | edit, "policy.json")
            with self.assertRaises(ValueError):
                self.inspect()
            with self.assertRaises(ValueError):
                c.inspect(self.root, replacement, self.tip)

    def test_local_object_drift_and_link_protection(self):
        a = self.source()
        parent = self.store([a], b"metrics")
        leaf = self.store([parent], b"summary", "aggregate")
        path = self.root / parent
        path.write_bytes(b"changed")
        self.assertEqual(self.inspect(leaf)["target"]["reasons"], ["upstream-blocked"])
        path.write_bytes(b"metrics")
        path.chmod(0o644)
        self.assertEqual(self.inspect(parent)["target"]["decision"], "hold")
        path.chmod(0o600)
        with tempfile.TemporaryDirectory() as outside:
            alias = Path(outside) / "alias"
            os.link(path, alias)
            self.assertEqual(self.inspect()["held"], 2)
            path.unlink()
            path.symlink_to(alias)
            self.assertEqual(self.inspect()["held"], 2)
        self.root.chmod(0o755)
        with self.assertRaises(ValueError):
            self.inspect()

    def test_dangling_parent_and_invalid_documents(self):
        self.source()
        self.store(["9"*64], b"unknown")
        with self.assertRaises(ValueError):
            self.inspect()
        for raw in [b'{"x":1,"x":2}', b'{"x":1e900}', b'{"x":NaN}']:
            with self.assertRaises(ValueError):
                c.decode(raw)

    def test_unregistered_storage_and_conflicting_version_pins(self):
        self.source()
        extra = put(self.root, b"unregistered derivative")
        with self.assertRaises(ValueError):
            self.inspect()
        (self.root / extra).unlink()
        first = self.entries[0]["body"]
        conflict = {k: first[k] for k in c.FIELDS["source"]}
        conflict.update(commit="d"*40, manifestSha256="e"*64)
        self.event("source", **conflict)
        with self.assertRaises(ValueError):
            self.inspect()

    def test_cli_target_and_fail_closed_behavior(self):
        first = self.source()
        self.event("hold", target=first)
        valid = [str(self.root), "--policy-sha256", self.pin, "--head-sha256", self.tip]
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            self.assertEqual(c.main(valid), 2)
            self.assertEqual(c.main([*valid, "--target", "3"*64]), 1)
        self.assertEqual(json.loads(out.getvalue())["held"], 1)
        self.assertNotIn(str(self.root), err.getvalue())

    def test_replaced_review_and_missing_file_quarantine_descendants(self):
        source = self.source()
        key = self.entries[0]["body"]["reviewSha256"]
        child = self.store([source], b"private test bytes")
        (self.root / key).write_bytes(encoded(self.review | {"expiresOn": date(30)}))
        self.assertEqual(self.inspect()["reasons"], {"source-evidence-failed": 1, "upstream-blocked": 1})
        self.assertEqual(put(self.root, self.review), key)
        (self.root / child).unlink()
        self.assertEqual(self.inspect()["reasons"], {"artifact-check-failed": 1})

    def test_changed_journal_while_checking_blocks_the_entire_audit(self):
        a = self.source()
        self.store([a], b"generated")
        original = c.stored

        def replace_journal(*args):
            original(*args)
            self.event("withdraw", target=a)

        with patch.object(c, "stored", side_effect=replace_journal):
            with self.assertRaises(ValueError):
                self.inspect()
        self.assertEqual(self.inspect()["held"], 2)


if __name__ == "__main__":
    unittest.main()
