"""Ephemeral synthetic custody journal, local object versions and no cloud access."""
from contextlib import redirect_stderr, redirect_stdout
from dataclasses import replace
import fcntl
from hashlib import sha256
from io import StringIO
import json
import os
from pathlib import Path
import stat
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import custody_restore as recovery
import test_corpus_lifecycle as fixture


class VersionedRestore(unittest.TestCase):
    def setUp(self):
        self.journal = fixture.Custody()
        self.journal.setUp()
        self.addCleanup(self.journal.doCleanups)
        self.vault = self.journal.root
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.replica = Path(tmp.name)
        self.replica.chmod(0o700)
        self.source = self.journal.source()
        self.content = b"private generated example"
        self.plan = None

    def prepare(self, parents=None, content=None, media="aggregate", *, expires=1, retention=1, keep=False):
        self.content = content if content is not None else self.content
        self.key = self.journal.store(parents or [self.source],self.content,media,expires=expires,retention=retention)
        registration = next(e for e in self.journal.entries if e["body"].get("objectSha256") == self.key)
        self.target = self.vault/self.key
        if not keep:
            self.target.unlink()
        fixture.put(self.replica,self.content)
        self.plan = dict(schema=recovery.PLAN,policySha256=self.journal.pin,
                         storeEventSha256=fixture.fingerprint(registration),locatorSha256="a"*64,
                         objectSha256=self.key,versionId="Generated+original/V1=",expectedLatestVersionId="Newer-v2",
                         validFrom=fixture.date(-2),expiresOn=fixture.date(1))
        self.capture = dict(schema=recovery.CAPTURE,locatorSha256=self.plan["locatorSha256"],
                            requestedVersionId=self.plan["versionId"],returnedVersionId=self.plan["versionId"],
                            latestVersionId=self.plan["expectedLatestVersionId"],deleteMarker=False,
                            latestDeleteMarker=False,objectSha256=self.key,bytes=len(self.content),observedOn=fixture.date(-1))
        return self.save()

    def save(self,plan=None,capture=None):
        approved = fixture.put(self.replica,self.plan if plan is None else plan)
        checked = self.capture if capture is None else capture
        observed = fixture.put(self.replica,dict(planSha256=approved,**checked))
        return recovery.Pins(self.journal.pin,self.journal.tip,approved,observed)

    def check(self,pins,restore=False):
        result = recovery.check_version(self.vault,self.replica,pins,restore=restore)
        self.assertIs(result["authorized"],False)
        self.assertIs(result["liveVerified"],False)
        self.assertIs(result["independentReviewRequired"],True)
        for secret in [self.key,self.journal.pin,self.journal.tip,pins.capture,pins.plan,"Generated+","Newer-v2",
                       str(self.vault),str(self.replica),"test-institution","test-review","ds000","private generated"]:
            self.assertNotIn(secret,json.dumps(result))
        return result

    def invoke(self,pins,restore=False):
        args = [str(self.vault),str(self.replica),"--policy-sha256",pins.policy,"--head-sha256",pins.head,
                "--plan-sha256",pins.plan,"--capture-sha256",pins.capture]
        out = StringIO()
        with redirect_stdout(out), redirect_stderr(out):
            code = recovery.main(args+["--restore"]*int(restore))
        return code, json.loads(out.getvalue())

    def test_read_only_check_then_one_object_repair_and_anonymous_recheck(self):
        pins = self.prepare(content=b"x"*(1024**2+57))
        names = set(self.replica.iterdir())
        code, result = self.invoke(pins)
        self.assertEqual((code,result["status"],result["publishedObjects"]),(0,"verified",0))
        self.assertTrue(result["targetMissing"] and result["historicalVersion"] and result["vaultHoldsRemain"])
        self.assertFalse(self.target.exists())
        self.assertEqual(set(self.replica.iterdir()),names)
        self.assertEqual(result,self.check(pins))
        code, outcome = self.invoke(pins,True)
        self.assertEqual((code,outcome["status"],outcome["publishedObjects"]),(0,"restored",1))
        self.assertFalse(outcome["vaultHoldsRemain"])
        self.assertEqual(set(self.replica.iterdir()),names)
        self.assertEqual(sha256(self.target.read_bytes()).hexdigest(),self.key)
        self.assertFalse(os.path.samefile(self.target,self.replica/self.key))
        self.assertEqual(stat.S_IMODE(self.target.stat().st_mode),0o600)
        self.assertEqual(self.target.stat().st_nlink,1)
        self.assertEqual(self.journal.inspect()["decision"],"consistent")
        self.assertFalse(self.check(pins)["targetMissing"])
        self.assertEqual(self.check(pins,True)["reason"],"destination-present")

    def test_registered_bids_report_uses_existing_manifest_and_registry_checks(self):
        report = self.journal.report()
        pins = self.prepare(content=fixture.encoded(report),media="bids-report")
        with patch.object(recovery.custody,"check_report",wraps=recovery.custody.check_report) as validate:
            self.assertEqual(self.check(pins,True)["status"],"restored")
            self.assertGreaterEqual(validate.call_count,2)
        self.assertEqual(self.journal.inspect()["decision"],"consistent")
        invalid = dict(report,dataset=dict(report["dataset"],version="2.0.1"))
        pins = self.prepare(content=fixture.encoded(invalid),media="bids-report")
        self.assertEqual(self.check(pins,True)["status"],"refused")
        self.assertFalse(self.target.exists())

    def test_retrieval_identity_version_size_and_delete_markers_are_mandatory(self):
        self.prepare()
        for key,bad in [("requestedVersionId","wrong"),("returnedVersionId","wrong"),("latestVersionId","wrong"),
                        ("locatorSha256","b"*64),("deleteMarker",True),("latestDeleteMarker",True),
                        ("latestDeleteMarker",0),("objectSha256","e"*64),("bytes",1),("bytes",True),
                        ("observedOn",fixture.date(-4)),("observedOn",fixture.date(1)),("extra","no")]:
            pins = self.save(capture=self.capture|{key:bad})
            with self.subTest(field=key), patch.object(recovery,"stage") as stage:
                self.assertEqual(self.check(pins,True)["status"],"refused")
                stage.assert_not_called()
                self.assertFalse(self.target.exists())
        for key,bad in [("storeEventSha256","b"*64),("policySha256","d"*64),("expiresOn",fixture.date(-1)),
                        ("versionId","null"),("versionId","latest"),("versionId",""),("expectedLatestVersionId",None)]:
            result = self.check(self.save(plan=self.plan|{key:bad}),True)
            self.assertEqual(result["status"],"refused")
        pins = self.save(plan=self.plan|{"expectedLatestVersionId":self.plan["versionId"]},
                         capture=self.capture|{"latestVersionId":self.plan["versionId"]})
        self.assertFalse(self.check(pins)["historicalVersion"])

    def test_blocked_descendant_never_reads_payload_and_old_head_is_rejected(self):
        another = self.journal.source(2)
        old = self.journal.store([self.source],b"first object")
        later = self.journal.source(version="1.0.1")
        combined = self.journal.store([later,another],b"joined features")
        previous = self.prepare([combined],media="backup")
        self.journal.event("withdraw",target=self.source)
        pins = replace(previous, head=self.journal.tip)
        with patch.object(recovery,"stage") as opened, patch.object(
                recovery.custody,"stored",wraps=recovery.custody.stored) as stored:
            self.assertEqual(self.check(previous,True)["status"],"refused")
            self.assertEqual(self.check(pins,True)["reason"],"custody-blocked")
            self.assertEqual(self.check(pins)["reason"],"custody-blocked")
            opened.assert_not_called()
            self.assertFalse(any(call.args[1]["objectSha256"] in {old,combined,self.key}
                                 for call in stored.call_args_list))
        self.assertFalse(self.target.exists())

    def test_custody_review_expiry_retention_and_missing_parent_each_block_repair(self):
        for i, options in enumerate([dict(expires=None),dict(expires=-1),dict(retention=-1)]):
            pins = self.prepare(content=f"generated-{i}".encode(),**options)
            self.assertEqual(self.check(pins,True)["reason"],"custody-blocked")
        parent = self.journal.store([self.source],b"upstream")
        pins = self.prepare(parents=[parent],content=b"new")
        (self.vault/parent).unlink()
        self.assertEqual(self.check(pins,True)["reason"],"custody-blocked")
        fixture.put(self.vault,b"upstream")
        self.journal.event("hold",target=self.key)
        self.assertEqual(self.check(replace(pins,head=self.journal.tip),True)["reason"],"custody-blocked")

    def test_change_in_signed_journal_or_policy_after_streaming_blocks_publication(self):
        pins = self.prepare()
        original = recovery.stage
        def changed_policy(*args):
            result = original(*args)
            fixture.put(self.vault,self.journal.policy|{"expiresOn":fixture.date(4)},"policy.json")
            return result
        with patch.object(recovery,"stage",side_effect=changed_policy):
            self.assertEqual(self.check(pins,True)["status"],"refused")
        self.assertFalse(self.target.exists())
        fixture.put(self.vault,self.journal.policy,"policy.json")
        def withdraw(*args):
            result = original(*args)
            self.journal.event("withdraw",target=self.source)
            return result
        with patch.object(recovery,"stage",side_effect=withdraw):
            self.assertEqual(self.check(pins,True)["status"],"refused")
        self.assertFalse(self.target.exists())
        self.assertTrue(all(p.is_file() for p in self.replica.iterdir()))

    def test_late_withdrawal_requires_isolation_and_never_triggers_deletion(self):
        pins = self.prepare()
        publish = recovery.publish
        def changed(*args):
            publish(*args)
            self.journal.event("withdraw",target=self.source)
        with patch.object(recovery,"publish",side_effect=changed):
            code,result = self.invoke(pins,True)
        self.assertEqual((code,result["status"],result["publishedObjects"]),(2,"isolate",1))
        self.assertEqual(self.journal.inspect(self.key)["target"]["decision"],"hold")
        self.assertTrue(self.target.exists())

    def test_interrupted_link_has_unknown_publication_count_and_requires_isolation(self):
        pins = self.prepare()
        link = os.link
        def interrupted(*args,**kwargs):
            link(*args,**kwargs)
            raise KeyboardInterrupt
        with patch.object(recovery.os,"link",side_effect=interrupted):
            code,result = self.invoke(pins,True)
        self.assertEqual((code,result["status"],result["publishedObjects"]),(2,"isolate",None))
        self.assertEqual(self.target.read_bytes(),self.content)

    def test_a_separate_accession_hold_is_reported_without_clearing_it(self):
        other = self.journal.source(2)
        self.journal.event("withdraw",target=other)
        pins = self.prepare()
        result = self.check(pins,True)
        self.assertEqual(result["status"],"restored")
        self.assertTrue(result["vaultHoldsRemain"])
        self.assertEqual(self.journal.inspect(other)["target"]["decision"],"hold")

    def test_corruption_and_concurrent_creation_never_replace_destination(self):
        pins = self.prepare()
        publish = recovery.publish
        def race(*args):
            fixture.put(self.vault,b"other writer",self.key)
            publish(*args)
        with patch.object(recovery,"publish",side_effect=race):
            self.assertEqual(self.check(pins,True)["reason"],"destination-present")
        self.assertEqual(self.target.read_bytes(),b"other writer")
        self.assertEqual(self.check(pins)["reason"],"custody-blocked")
        self.assertEqual(self.check(pins,True)["reason"],"destination-present")
        self.assertEqual(self.target.read_bytes(),b"other writer")

    def test_altered_replica_and_evidence_are_refused_without_private_errors(self):
        pins = self.prepare()
        archive = self.replica/self.key
        for raw in (b"z"*len(self.content),b"x",b"x"+self.content):
            archive.write_bytes(raw)
            self.assertEqual(self.check(pins,True)["status"],"refused")
            self.assertFalse(self.target.exists())
        archive.write_bytes(self.content)
        for pin in (pins.plan,pins.capture):
            path = self.replica/pin
            before = path.read_bytes()
            path.write_bytes(before+b" ")
            self.assertEqual(self.check(pins)["status"],"refused")
            path.write_bytes(before)
        duplicate = fixture.put(self.replica,b'{"versionId":"A","versionId":"B"}')
        self.assertEqual(self.check(replace(pins,plan=duplicate))["status"],"refused")
        output = StringIO()
        with redirect_stdout(output), redirect_stderr(output):
            self.assertEqual(recovery.main(["--token=PRIVATE"]),1)
        self.assertNotIn("PRIVATE",output.getvalue())
        self.assertEqual(json.loads(output.getvalue())["status"],"refused")

    def test_wrong_permissions_links_and_busy_vault_are_never_written(self):
        pins = self.prepare()
        with recovery.custody.vault(self.vault) as locked:
            fcntl.flock(locked,fcntl.LOCK_EX|fcntl.LOCK_NB)
            self.assertEqual(self.check(pins,True)["status"],"refused")
        self.replica.chmod(0o755)
        self.assertEqual(self.check(pins,True)["status"],"refused")
        self.replica.chmod(0o700)
        raw = self.replica/self.key
        raw.chmod(0o644)
        self.assertEqual(self.check(pins,True)["status"],"refused")
        raw.chmod(0o600)
        alias = self.replica/"alias"
        os.link(raw,alias)
        self.assertEqual(self.check(pins,True)["status"],"refused")
        raw.unlink()
        raw.symlink_to(alias)
        self.assertEqual(self.check(pins,True)["status"],"refused")
        self.assertFalse(self.target.exists())


if __name__ == "__main__":
    unittest.main()
