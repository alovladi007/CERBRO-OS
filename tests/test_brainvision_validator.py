"""A real negative result must stay on hold and expose counts only."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from brainvision_validator import reduce_report, COMMIT


class Diagnostic(unittest.TestCase):
    def setUp(self):
        self.report = dict(summary=dict(schemaVersion='2.1.0-dev', totalFiles=5585,
                                        subjects=list(range(60)), sessions=list(range(3)),
                                        modalities=['EEG'], subjectMetadata=['private']),
                           issues=dict(issues=[
                               dict(severity='error',code='REQUIRED_COORDSYSTEM',location='private'),
                               dict(severity='warning',code='AGE_UNITS',issueMessage='private')]))

    def test_no_detail_exposed(self):
        report = reduce_report(self.report, 16)
        self.assertNotIn('private', json.dumps(report))
        self.assertFalse(report['payloadValidated'])
        self.assertEqual(report['decision'], 'hold')
        for code in (0, 1, -1):
            with self.assertRaises(ValueError):
                reduce_report(self.report, code)
        self.report['issues']['issues'][0]['code'] = 'private'
        with self.assertRaises(ValueError):
            reduce_report(self.report, 16)

    def test_committed_aggregate(self):
        src = (ROOT / 'web/lib/brainvision-validator.mjs').read_text()
        artifact = json.loads(src.split('export const diagnostic = ')[1].strip().removesuffix(';'))
        self.assertEqual(artifact['commit'], COMMIT)
        self.assertEqual(artifact['decision'], 'hold')
        self.assertFalse(artifact['payloadValidated'])
        for severity, number in [('error', 541), ('warning', 45492)]:
            counts = artifact['findings'][severity]
            self.assertEqual(counts['total'], number)
            self.assertEqual(sum(counts['byCode'].values()), number)
        self.assertEqual(artifact['findings']['warning']['byCode']['EEG_CHANNEL_COUNT_MISMATCH'], 3 * 201)
