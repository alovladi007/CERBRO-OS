"""Check a private, independently pinned evidence summary offline. Never authorizes deployment."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import re
import sys

PLANES = ('commercial', 'research')
LIMIT = 64 * 1024


def require(valid, code):
    if not valid:
        raise ValueError(code)


def fields(record, names):
    require(type(record) is dict and record.keys() == set(names.split()), 'schema')


def unique_object(pairs):
    obj = dict(pairs)
    require(len(obj) == len(pairs), 'duplicate-field')
    return obj


def matches(pattern, value):
    return type(value) is str and re.fullmatch(pattern, value) is not None


def digest(value):
    require(matches('[a-f0-9]{64}', value) and value != '0' * 64, 'fingerprint')
    return value


def check(raw, expected, now):
    require(0 < len(raw) <= LIMIT and sha256(raw).hexdigest() == digest(expected), 'bundle')
    doc = json.loads(raw.decode('utf8'), object_pairs_hook=unique_object)
    fields(doc, 'schema commercial research')
    require(doc['schema'] == 'cerbro-aws-evidence-v1', 'schema')
    references = set()

    def independent(value):
        require(digest(value) not in references, 'reused-reference')
        references.add(value)

    def observed(value):
        require(matches(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z', value), 'timestamp')
        stamp = datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)
        require(now - timedelta(days=30) <= stamp <= now, 'stale-or-future')

    for name in PLANES:
        p = doc[name]
        fields(p, 'account caller workloadRole storageKey stateBackendSha256 identitySha256 observedUTC denials restore')
        account = p['account']
        require(matches('[0-9]{12}', account), 'account')
        observed(p['observedUTC'])
        role = rf'arn:aws:iam::{account}:role/(?:[\w+=,.@-]+/)*([a-zA-Z0-9+=,.@_-]{{1,64}})'
        require(matches(role, p['workloadRole']), 'workload-role')
        role_name = p['workloadRole'].rsplit('/', 1)[1]
        require(matches(rf'arn:aws:sts::{account}:assumed-role/{re.escape(role_name)}/[a-zA-Z0-9+=,.@_-]{{2,64}}',
                        p['caller']), 'caller')
        key_id = r'(?:[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|mrk-[a-f0-9]{32})'
        require(matches(rf'arn:aws:kms:us-east-1:{account}:key/{key_id}', p['storageKey']), 'storage-key')
        independent(p['stateBackendSha256'])
        independent(p['identitySha256'])

    a, b = (doc[name] for name in PLANES)
    require(a['account'] != b['account'], 'shared-account')
    require(a['storageKey'].split('/')[-1] != b['storageKey'].split('/')[-1], 'shared-key')
    for name, other in (PLANES, PLANES[::-1]):
        source, target = doc[name], doc[other]
        targets = {'sts:AssumeRole': target['workloadRole'], 'kms:Decrypt': target['storageKey'],
                   's3:GetObject': f"arn:aws:s3:::cerbro-{other}-{target['account']}-science/isolation-probe"}
        denials = source['denials']
        require(type(denials) is dict and denials.keys() == targets.keys(), 'incomplete-denials')
        for action, resource in targets.items():
            event = denials[action]
            fields(event, 'principal target result observedUTC evidenceSha256')
            require(event['principal'] == source['caller'] and event['target'] == resource and
                    event['result'] == 'AccessDenied', 'denial')
            observed(event['observedUTC'])
            independent(event['evidenceSha256'])
        drill = source['restore']
        fields(drill, 'completedUTC offsite encryption backupKeyRefSha256 sourceSha256 restoredSha256 evidenceSha256')
        observed(drill['completedUTC'])
        require(drill['offsite'] is True and drill['encryption'] == 'AES-256-GCM' and
                digest(drill['sourceSha256']) == drill['restoredSha256'], 'restore')
        independent(drill['backupKeyRefSha256'])
        independent(drill['evidenceSha256'])


if __name__ == '__main__':
    report = {'scope': 'offline-summary-only', 'liveVerified': False, 'authorized': False}
    try:
        require(len(sys.argv) == 2, 'arguments')
        check(sys.stdin.buffer.read(LIMIT + 1), sys.argv[1], datetime.now(timezone.utc))
    except (ValueError, OSError, RecursionError):
        print(json.dumps(dict(report, status='rejected')))
        sys.exit(1)
    print(json.dumps(dict(report, status='consistent', planes=2, denialRecords=6, restoreRecords=2)))
