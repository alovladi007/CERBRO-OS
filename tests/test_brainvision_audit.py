"""Synthetic edge cases and optional offline verification against the pinned public Git metadata."""
import os
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import brainvision_audit as audit


class BrainVisionAudit(unittest.TestCase):
    def test_separate_type_from_total_count(self):
        for eeg, misc, expected in [(60, 1, 'type'), (64, 0, 'total'), (61, 0, 'match')]:
            record = dict(channels=list(range(61)), count=eeg, mismatch=eeg != 61,
                          irregular=False, signalBytes=36_600_000)
            sidecar = dict.fromkeys(audit.OTHER, 0) | dict(EEGChannelCount=eeg, MiscChannelCount=misc,
                                                         EEGReference="FCz")
            self.assertEqual(audit.category(record, sidecar), (expected, False))
            self.assertEqual(audit.category(record | dict(irregular=True, signalBytes=34_944_394),
                                            sidecar), (expected, True))
            for change in [dict(EEGReference='unknown'), dict(MiscChannelCount=True),
                           dict(MiscChannelCount=3), dict(EOGChannelCount=1)]:
                with self.assertRaises(ValueError):
                    audit.category(record, sidecar | change)
            # Divisibility by the frame width alone would not catch this shortened recording.
            with self.assertRaises(ValueError):
                audit.category(record | dict(signalBytes=36_600_000 - 244), sidecar)

    def test_people_are_not_recordings(self):
        result = audit.summarize([('a','type',False), ('a','match',True), ('b','match',False),
                                  ('c','total',True), ('d','match',True), ('e','type',False)])
        self.assertEqual(result["people"], dict(channelOnly=1, sizeOnly=1, both=2, noFlags=1))
        self.assertEqual(result["bothFlags"], 1)
        self.assertEqual(result["sizeMismatch"], 3)
        self.assertEqual(result["typeOnlyDisagreement"], 2)
        self.assertEqual(result["totalDisagreement"], 1)

    @unittest.skipUnless(os.environ.get("DS004148_METADATA"), "offline release metadata optional")
    def test_published_aggregate(self):
        result = audit.module(audit.audit(Path(os.environ["DS004148_METADATA"])))
        self.assertEqual(result, (audit.LIB / "brainvision-audit.mjs").read_text())
        self.assertNotIn("sub-", result)
        self.assertNotIn(".eeg", result)
