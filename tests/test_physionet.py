"""Offline generated controls, never download EEG in CI."""
import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import physionet_baseline as eeg
import physionet_fetch as fetch


class PublicEEG(unittest.TestCase):
    def test_source_integrity(self):
        with self.assertRaises(ValueError):
            fetch.inventory(b"replacement")
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)/"target"
            target.write_bytes(b"ok")
            digest = hashlib.sha256(b"ok").hexdigest()
            self.assertEqual(fetch.verified(target,digest), b"ok")
            link = target.with_name("link")
            link.symlink_to(target)
            with self.assertRaises(ValueError):
                fetch.verified(link,digest)
            target.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                fetch.verified(target,digest)

    def test_paired_inference(self):
        self.assertEqual(len(eeg.TRAIN),64)
        result=eeg.summarize(np.array([[0,1]]*6+[[1,1]]*4))
        self.assertEqual(result["balancedAccuracy"],.8)
        self.assertEqual(result["pairedP"],.03125)
        self.assertEqual(result["confusion"],[[6,4],[0,10]])
        self.assertEqual(eeg.summarize(np.ones((4,2),int))["pairedP"],1)
        with self.assertRaisesRegex(ValueError,"Insufficient eligible"):
            eeg.evaluate([None]*17,[None]*8)
        with self.assertRaisesRegex(ValueError,"Insufficient eligible"):
            eeg.evaluate([None]*32,[None]*19)

    def test_common_reference_and_alpha(self):
        t = np.arange(9600)/160
        avg = 15*np.sin(2*np.pi*60*t)
        x = avg+np.stack([10*np.sin(2*np.pi*f*t)+4*np.cos(2*np.pi*6*t)+7*np.sin(2*np.pi*19*t)
                         for f in (9,10,11,12)])
        y = eeg.preprocess(x,avg)
        np.testing.assert_allclose(y,eeg.preprocess(x-avg,np.zeros_like(avg)),atol=1e-9)
        result=eeg.extract(y)
        self.assertEqual(result["kept"],30)
        np.testing.assert_allclose(10**result["alpha"],50,rtol=1e-4)
        y[1,:320*6]=0
        self.assertEqual(eeg.extract(y)["kept"],24)
        y[1,:320*7]=0
        self.assertEqual(eeg.extract(y),{"kept":23})

    def test_evidence_source_binding(self):
        import json
        js=(Path(__file__).resolve().parents[1]/"web/lib/eegmmidb-evidence.mjs").read_text()
        summary=json.loads(js.split("export const evidence = ")[1].strip().rstrip(";"))
        self.assertEqual(summary["scriptSha256"],hashlib.sha256(Path(eeg.__file__).read_bytes()).hexdigest())
        self.assertEqual(summary["amendment"],eeg.AMENDMENT)
        self.assertEqual(summary["indexSha256"],fetch.PIN)
