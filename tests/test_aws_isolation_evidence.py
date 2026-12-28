"""Synthetic records only. No AWS account, client or network is used."""
from datetime import datetime, timezone
from hashlib import sha256
from pathlib import Path
import json
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import aws_isolation_evidence as evidence


def fingerprint(label):
    return sha256(label.encode()).hexdigest()


def fixture():
    stamp = '2026-12-28T01:00:00Z'
    doc = dict(schema='cerbro-aws-evidence-v1')
    for i, name in enumerate(evidence.PLANES, 1):
        account = str(i) * 12
        doc[name] = dict(account=account, caller=f'arn:aws:sts::{account}:assumed-role/worker/synthetic',
                         workloadRole=f'arn:aws:iam::{account}:role/worker',
                         storageKey=f'arn:aws:kms:us-east-1:{account}:key/mrk-{str(i)*32}',
                         stateBackendSha256=fingerprint(name+'state'), identitySha256=fingerprint(name+'identity'),
                         observedUTC=stamp, denials={},
                         restore=dict(completedUTC=stamp, offsite=True, encryption='AES-256-GCM',
                                      backupKeyRefSha256=fingerprint(name+'backup-key-ref'),
                                      sourceSha256=fingerprint(name+'payload'), restoredSha256=fingerprint(name+'payload'),
                                      evidenceSha256=fingerprint(name+'drill')))
    for name, other in (evidence.PLANES, evidence.PLANES[::-1]):
        target = doc[other]
        bucket = f"arn:aws:s3:::cerbro-{other}-{target['account']}-science/isolation-probe"
        for action, resource in [('sts:AssumeRole', target['workloadRole']), ('kms:Decrypt', target['storageKey']),
                                 ('s3:GetObject', bucket)]:
            doc[name]['denials'][action] = dict(principal=doc[name]['caller'], target=resource, result='AccessDenied',
                                                observedUTC=stamp, evidenceSha256=fingerprint(name+action))
    return doc


class EvidenceTests(unittest.TestCase):
    def verify(self, doc):
        data = json.dumps(doc).encode()
        evidence.check(data, sha256(data).hexdigest(), datetime(2026, 12, 29, tzinfo=timezone.utc))

    def test_consistent_summary(self):
        self.verify(fixture())

    def test_consistent_summary_never_claims_live_access_or_authorization(self):
        stamp = datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        raw = json.dumps(fixture()).replace('2026-12-28T01:00:00Z', stamp).encode()
        result = subprocess.run([sys.executable, evidence.__file__, sha256(raw).hexdigest()],
                                input=raw, capture_output=True, check=True)
        self.assertFalse(result.stderr)
        self.assertEqual(json.loads(result.stdout), dict(status='consistent', scope='offline-summary-only',
                                                         liveVerified=False, authorized=False, planes=2,
                                                         denialRecords=6, restoreRecords=2))

    def test_reject_reuse_wrong_plane_missing_or_unverified_evidence(self):
        c = fixture()['commercial']
        cases = [('account', c['account']), ('caller', c['caller']), ('workloadRole', c['workloadRole']),
                 ('stateBackendSha256', c['stateBackendSha256']), ('storageKey', c['storageKey']),
                 ('identitySha256', c['identitySha256']), ('observedUTC', '2026-11-01T00:00:00Z'),
                 ('denials', {}), ('denials.s3:GetObject.result', 'NoSuchKey'),
                 ('denials.kms:Decrypt.target', fixture()['research']['storageKey']),
                 ('denials.sts:AssumeRole.principal', c['caller']), ('restore.offsite', 1),
                 ('restore.encryption', 'plain'), ('restore.completedUTC', '2027-01-01T00:00:00Z'),
                 ('restore.restoredSha256', fingerprint('mismatch')),
                 ('restore.backupKeyRefSha256', c['restore']['backupKeyRefSha256']),
                 ('restore.evidenceSha256', c['restore']['evidenceSha256']), ('credential', 'forbidden')]
        for key, value in cases:
            with self.subTest(key=key):
                d = fixture()
                record = d['research']
                *path, field = key.split('.')
                for step in path:
                    record = record[step]
                record[field] = value
                with self.assertRaises(ValueError):
                    self.verify(d)

    def test_cli_rejects_malformed_or_unpinned_summary_without_exposing_inputs(self):
        valid = json.dumps(fixture()).encode()
        for raw in [b'{"caller":"sensitive","caller":0}', b'x' * (evidence.LIMIT + 1), valid, b'\xff']:
            pin = 'a' * 64 if raw == valid else sha256(raw).hexdigest()
            r = subprocess.run([sys.executable, evidence.__file__, pin], input=raw, capture_output=True)
            self.assertEqual(r.returncode, 1)
            self.assertFalse(r.stderr)
            self.assertEqual(json.loads(r.stdout), dict(status='rejected', scope='offline-summary-only',
                                                        liveVerified=False, authorized=False))
