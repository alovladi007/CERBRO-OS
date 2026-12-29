"""Exercise both real MRI analysis stages on small, generated NIfTI data."""
from copy import deepcopy
import datetime as dt
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
sys.path.insert(0, str(ROOT/"tests"))
from verify_fmri_capacity import generate
import fmri_receipt as receipt


def put(path, obj):
    path.write_bytes(receipt.canonical(obj))
    return receipt.rigid.digest(path)


class Receipt(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        tmp = TemporaryDirectory()
        cls.addClassCleanup(tmp.cleanup)
        root = cls.folder = Path(tmp.name).resolve()
        inputs, _, policy = generate(root)
        path = root/"bold.nii"
        image = nib.load(path)
        original = np.asarray(image.dataobj)
        nib.save(nib.Nifti1Image(np.concatenate([original,original[...,:16]],axis=3),
                                 image.affine,image.header),path)
        inputs["bold"]["sha256"] = receipt.rigid.digest(path)
        today = dt.date.today().isoformat()
        review = root/"restricted.txt"
        review.write_text("Local synthetic fixture. PRIVATE_REVIEW.")
        attestation = dict(reviewer="PRIVATE_OPERATOR", purpose="local-research", processingCleared=True,
                           reviewedOn=today, expiresOn=today, sourceReviewSha256=receipt.rigid.digest(review))
        cls.motion = dict(schema=receipt.rigid.METHOD, inputs=inputs, analysis=policy,
                          review=dict(attestation,landmarksIndependent=True))
        first = root/"first.json"
        cls.initial = put(first, cls.motion)
        sidecar = root/"sidecar.json"
        timing = put(sidecar, dict(SliceEncodingDirection="k-", RepetitionTime=1.5,
                      SliceTiming=[i/6 for i in range(9)]*2, MultibandAccelerationFactor=2,
                      PatientName="PRIVATE_HEADER"))
        cls.bind_args = (root,"key.json",first.name,cls.initial,review.name,sidecar.name)
        cls.source = receipt.bind(*cls.bind_args)
        prior = receipt.rigid.run(first, cls.initial, "motion.json")
        cls.policy = dict(reference_seconds=.75, before=0, after=0, motion_terms=6, highpass_seconds=None,
                          min_df=20, min_retained=30, max_condition=1e6)
        cls.follow = dict(schema=receipt.timing.SCHEMA, analysis=cls.policy,
                    review=dict(attestation,timingVerified=True,nativeUncorrected=True),
                    inputs={k:inputs[k] for k in ("bold","atlas")} |
                    dict(motion=dict(name=prior.name,sha256=receipt.rigid.digest(prior)),
                         sidecar=dict(name=sidecar.name,sha256=timing)))
        plan = root/"second.json"
        cls.checked = put(plan,cls.follow)
        report = receipt.timing.run(plan, cls.checked, "corrected.json")
        cls.verify_args = (root,"key.json",plan.name,cls.checked,report.name,receipt.rigid.digest(report))
        cls.a = json.loads(prior.read_bytes())
        cls.b = json.loads(report.read_bytes())

    def test_full_private_recheck_and_recovery(self):
        note = receipt.verify(*self.verify_args)
        self.assertEqual(note["source"], self.source["commitment"])
        self.assertEqual(note["counts"]["retained"],44)
        self.assertEqual(note["counts"]["residualDf"],36)
        self.assertEqual(note["counts"]["adjacentPairs"],43)
        checksum = note.pop("sha256")
        self.assertEqual(sha256(receipt.canonical(note)).hexdigest(),checksum)
        self.assertFalse(list(self.folder.glob(".recheck-*")))
        private = json.loads((self.folder/"key.json").read_bytes())
        self.assertEqual(self.source,receipt.token(private))
        self.assertEqual((self.folder/"key.json").stat().st_mode & 0o777,0o600)
        for forbidden in ("PRIVATE", "bold.nii", "motion.json", "review", str(self.folder), self.initial,
                          private["secret"], self.checked, "labels", "targetIndices"):
            self.assertNotIn(forbidden, json.dumps(note))

    def test_input_binding_and_anchor_immutability(self):
        with self.assertRaises(ValueError):
            receipt.bind(*self.bind_args)
        root,_,*rest = self.bind_args
        other = receipt.bind(root,"other.json",*rest)
        self.assertNotEqual(self.source, other)
        args = list(self.verify_args)
        for i in (3,5):
            broken = args.copy()
            broken[i] = "a"*64
            with self.assertRaises(ValueError):
                receipt.verify(*broken)
        original = (root/"restricted.txt").read_bytes()
        try:
            (root/"restricted.txt").write_text("changed")
            with self.assertRaises(ValueError):
                receipt.verify(*args)
        finally:
            (root/"restricted.txt").write_bytes(original)

    def test_changed_policy_and_review(self):
        for i,change in enumerate(({"processingCleared":1}, {"reviewedOn":"2099-01-01"},
                                   {"expiresOn":"2000-01-01"}, {"landmarksIndependent":False},
                                   {"sourceReviewSha256":"b"*64})):
            spec = deepcopy(self.motion)
            spec["review"].update(change)
            filename = f"bad-{i}.json"
            checksum = put(self.folder/filename, spec)
            with self.assertRaises(ValueError):
                receipt.bind(self.folder,"should-not-exist.json",filename,checksum,"restricted.txt","sidecar.json")
        self.assertFalse((self.folder/"should-not-exist.json").exists())

    def test_readable_but_inconsistent_outputs(self):
        for key in ("unsupported","retained","sourceRejected","edge","inputFrames"):
            data = deepcopy(self.b)
            data["attrition"][key] += 1
            with self.assertRaises(ValueError):
                receipt.counters(self.a,data)
        for key in ("commonVoxels","labels","targetIndices"):
            data = deepcopy(self.b)
            data[key][0] += 1
            with self.assertRaises(ValueError):
                receipt.counters(self.a,data)
        different = deepcopy(self.b)
        different["connectivity"]["corrected"][0] += .005
        path = self.folder/"different.json"
        checksum = put(path,different)
        with self.assertRaisesRegex(ValueError,"bytes differ"):
            receipt.verify(*self.verify_args[:-2],path.name,checksum)
        self.assertFalse(list(self.folder.glob(".recheck-*")))

    def test_cli_rejects_without_echoing_pending_inputs(self):
        args = [sys.executable,"-I","-B",str(ROOT/"scripts/fmri_receipt.py"),"source",str(self.folder)]
        checked = subprocess.run(args+["key.json"],capture_output=True,check=True,timeout=60)
        self.assertEqual(json.loads(checked.stdout),self.source)
        bad = subprocess.run(args+["PRIVATE_CASE.json"],capture_output=True,timeout=60)
        self.assertNotEqual(bad.returncode,0)
        self.assertFalse(bad.stdout)
        self.assertNotIn(b"PRIVATE_CASE",bad.stderr)
        self.assertNotIn(str(self.folder).encode(),bad.stderr)


if __name__ == "__main__":
    unittest.main()
