"""Offline fixtures only. Exercise actual EDF parsing with a synthetic validator stub."""
import datetime
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest

import nibabel as nib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import bids_neuro as n
import forecast_holdout as h
from batch_gpu_plan import definition
from test_bids_formats import git, write_edf


class NeuroExpansion(unittest.TestCase):
    def test_holdout_selection(self):
        lock = h.load_manifest()
        self.assertEqual(set(h.models()), {"original","pooled"})
        self.assertEqual(len(lock["assets"]),81)
        self.assertEqual(len({a["subjectHash"] for a in lock["assets"]}),21)
        def asset(species, sid):
            return dict(access=[{"status":"dandi:OpenAccess"}],
                        wasAttributedTo=[dict(identifier=sid,species=dict(identifier=species))])
        self.assertEqual(h.classify(asset(h.MOUSE,"A"), {"a"})[0],"overlap")
        self.assertEqual(h.classify(asset(h.MOUSE,"B"), {"a"})[0],"holdout")
        self.assertEqual(h.classify(asset(h.MONKEY,"C"), {"a"})[0],"otherSpecies")
        with self.assertRaises(ValueError):
            h.classify(asset("unknown","C"), set())

    def test_subject_held_out_motor_and_sleep(self):
        rng = np.random.default_rng(38)
        for task, (duration, labels) in n.TASKS.items():
            rows = []
            for subject, split in enumerate(["train"]*6+["validation"]*2+["test"]*2):
                for label in range(len(labels)):
                    t = np.arange(duration*128)/128
                    epoch = np.sin(2*np.pi*[2,6,10,18,34][label]*t)+0.1*rng.normal(size=t.shape)
                    rows.append((subject, split, label, n.spectrum(epoch[None,:],128)))
            scores = n.classify(rows, task)
            self.assertEqual(scores["test"]["balancedAccuracy"], 1.)
            self.assertEqual(scores["test"]["epochs"], len(labels)*2)
            with self.assertRaises(ValueError):
                n.classify(rows+[(0,"test",0,rows[0][3])],task)
        with self.assertRaises(ValueError):
            n.spectrum(np.zeros((2,512)),128)

    def test_frozen_transform(self):
        a = np.random.default_rng(5).normal(size=(30,20))
        b = n.representation(a, a[:2])
        c = n.representation(a, a[:2]*10000)
        np.testing.assert_allclose(b[0],c[0])

    def test_roi_residuals_and_geometry(self):
        rng = np.random.default_rng(4)
        x, motion = rng.normal(size=(2,80))
        data = np.array([x+100*motion,-x+100*motion]).reshape(2,1,1,80)
        labels = np.array([1,2],dtype=np.int16).reshape(2,1,1)
        aff = np.eye(4)
        atlas = nib.Nifti1Image(labels,aff)
        bold = nib.Nifti1Image(data,aff)
        features = n.mri_features(atlas,bold,atlas,motion[:,None])
        np.testing.assert_allclose(features,[1,2,-1],atol=1e-7)
        with self.assertRaises(ValueError):
            n.mri_features(atlas,bold,nib.Nifti1Image(labels,aff*2),motion[:,None])
        with self.assertRaises(ValueError):
            n.connectivity(data,labels,np.ones((80,1)))

    def test_review_bound_edf_pipeline(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)/"dataset"
            root.mkdir()
            git(root,"init","-q")
            git(root,"config","user.name","Test")
            git(root,"config","user.email","test@example.invalid")
            (root/"dataset_description.json").write_text(json.dumps(
                dict(Name="Synthetic",License="CC0",DatasetType="raw",BIDSVersion="1.9.0")))
            events = {}
            for i in range(6):
                path = root/f"sub-{i}/eeg/sub-{i}_task-synthetic_eeg.edf"
                path.parent.mkdir(parents=True)
                write_edf(path)
                raw = bytearray(path.read_bytes())
                for sec in range(4):
                    t = np.arange(256)/256
                    v = (6000*np.sin(2*np.pi*(6 if sec<2 else 18)*t+i*.2)).astype("<i2")
                    start = 768 + sec*1024
                    raw[start:start+512] = v.tobytes()
                path.write_bytes(raw)
                events[path.relative_to(root).as_posix()] = [[0,"left"],[512,"right"]]
            git(root,"add",".")
            git(root,"commit","-qm","Generated motor EEG")
            git(root,"tag","1.0.0")
            commit = git(root,"rev-parse","HEAD")
            protocol = json.dumps(dict(commit=commit,task="motor",channels=["Fz"],events=events)).encode()
            day = datetime.date.today().isoformat()
            review = dict(schema="cerebro-openneuro-review-v1",repository="openneuro",accession="ds000001",
                version="1.0.0",commit=commit,sourceUrl="https://openneuro.org/datasets/ds000001/versions/1.0.0",
                license="CC0-1.0",publicSnapshot=True,privacyCleared=True,commercialUseCleared=True,
                restrictions="none",purpose="local-processing",processingCleared=True,permittedModalities=["eeg"],
                reviewer="test-only",reviewedOn=day,expiresOn=day,trainingTask="motor",benchmarkCleared=True,
                modelTrainingCleared=True,protocolSha256=hashlib.sha256(protocol).hexdigest())
            stub = Path(tmp)/"stub"
            stub.write_text("#!/bin/sh\nexit 0\n")
            stub.chmod(0o700)
            def run(data):
                return n.eeg_benchmark(root,review,data,"motor",stub,n.digest_file(stub),"ab"*32)
            result = run(protocol)
            self.assertEqual(result["scores"]["test"]["balancedAccuracy"],1.)
            self.assertNotIn("sub-",json.dumps(result))
            with self.assertRaises(ValueError):
                run(protocol+b" ")
            review["modelTrainingCleared"] = False
            with self.assertRaises(ValueError):
                run(protocol)

    def test_compute_boundaries(self):
        job = definition("1"*12,"2"*12,"a"*64)
        self.assertEqual(job["timeout"]["attemptDurationSeconds"],600)
        self.assertTrue(job["containerProperties"]["readonlyRootFilesystem"])
        self.assertNotIn("jobRoleArn",job["containerProperties"])
        with self.assertRaises(ValueError):
            definition("1"*12,"1"*12,"a"*64)
        with self.assertRaises(ValueError):
            definition("1"*12,"2"*12,"latest")

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Optional paired model runtime")
    def test_paired_cpu(self):
        from neuro_pair import benchmark
        result = benchmark("cpu")
        self.assertLess(result["eegToMriMse"],result["mriMeanBaselineMse"])
        self.assertLess(result["mriToEegMse"],result["eegMeanBaselineMse"])

    @unittest.skipUnless(importlib.util.find_spec("torch"), "Optional paired model runtime")
    def test_scaled_paired_cpu(self):
        from neuro_pair_scale import benchmark, fixture
        _, groups = fixture()
        self.assertFalse(set(groups[:3072]) & set(groups[3072:]))
        self.assertFalse(set(groups[3072:3584]) & set(groups[3584:]))
        result = benchmark()
        self.assertEqual(result["pairs"], [3072, 512, 512])
        for direction in ["eegToImaging", "imagingToEeg"]:
            scores = result[direction]
            self.assertLess(scores["networkMse"], scores["meanMse"])
            self.assertLess(scores["networkMse"], scores["shiftedMse"])
