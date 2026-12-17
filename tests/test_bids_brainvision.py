"""Generated signals and keys only. No participant data or approvals."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import mne
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import bids_brainvision as bv

CHANNELS = bv.CHANNELS + [f"Other{i}" for i in range(57)]


def fixture():
    common = "[Common Infos]\nDataFile=test.eeg\n"
    header = ("Brain Vision Data Exchange Header File Version 1.0\n" + common +
              "MarkerFile=test.vmrk\nDataFormat=BINARY\nDataOrientation=MULTIPLEXED\n"
              "NumberOfChannels=61\nSamplingInterval=2000\n[Binary Infos]\n"
              "BinaryFormat=IEEE_FLOAT_32\n[Channel Infos]\n" +
              "".join(f"Ch{i}={ch},,0.5,uV\n" for i, ch in enumerate(CHANNELS, 1)))
    marker = ("Brain Vision Data Exchange Marker File Version 1.0\n" + common +
              "[Marker Infos]\nMk1=New Segment,,1,1,0,\n")
    samples = np.tile(20*np.sin(2*np.pi*10*np.arange(4000)/500)[:, None], (1, 61))
    return header.encode(), marker.encode(), samples.astype("<f4").tobytes()


class BrainVision(unittest.TestCase):
    def test_calibration_matches_mne_and_known_alpha_power(self):
        h, m, signal = fixture()
        uv = bv.decode(h, m, signal, "test", CHANNELS, samples=4000)
        with tempfile.TemporaryDirectory() as tmp:
            for ext, data in zip(["vhdr", "vmrk", "eeg"], [h, m, signal]):
                (Path(tmp)/("test."+ext)).write_bytes(data)
            raw = mne.io.read_raw_brainvision(Path(tmp)/"test.vhdr", verbose="ERROR")
            np.testing.assert_allclose(uv, raw.get_data(picks=bv.CHANNELS)*1e6, atol=1e-9)
        x, kept = bv.features(uv)
        self.assertEqual(kept, 4)
        np.testing.assert_allclose(10**x[4:8], 50, rtol=1e-6)
        with self.assertRaises(ValueError):
            bv.features(np.zeros_like(uv))

    def test_unsupported_layout_and_unsafe_paths(self):
        h, m, signal = fixture()
        for a, b, c in [(h.replace(b"test.eeg", b"../test.eeg"), m, signal),
                        (h, m.replace(b"test.eeg", b"/test.eeg"), signal),
                        (h.replace(b"O1,", b"Oz,"), m, signal),
                        (h.replace(b"0.5,uV", b"0,uV"), m, signal),
                        (h.replace(b"2000", b"4000"), m, signal),
                        (h, m.replace(b",1,1,", b",3,1,"), signal),
                        (h, m, signal[4:]), (h, m, b"\xff"*4+signal[4:])]:
            with self.subTest(), self.assertRaises(ValueError):
                bv.decode(a, b, c, "test", CHANNELS, samples=4000)

    def test_annex_identity_and_strong_digest(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            rel = "sub-X/ses-Y/eeg/test.eeg"
            (root/rel).parent.mkdir(parents=True)
            data = b"generated"
            key = f"MD5E-s9--{hashlib.md5(data, usedforsecurity=False).hexdigest()}.eeg"
            obj = root/".git/annex/objects/ab/cd"/key/key
            obj.parent.mkdir(parents=True)
            obj.write_bytes(data)
            link = "../../../"+str(obj.relative_to(root))
            (root/rel).symlink_to(link)
            entry = ("120000", bv.git_blob_digest(link.encode()))
            sha = bv.digest_bytes(data)
            self.assertEqual(bv.payload(root, rel, entry, sha), data)
            for invalid, digest in [(entry,"0"*64), (("120000","x"),sha)]:
                with self.assertRaises(ValueError):
                    bv.payload(root, rel, invalid, digest)
            obj.write_bytes(b"corrupted")
            with self.assertRaises(ValueError):
                bv.payload(root, rel, entry, sha)

    def test_review_binds_private_inputs_before_snapshot(self):
        today = dt.date.today().isoformat()
        review = dict(schema="cerebro-openneuro-review-v1", repository="openneuro", accession="ds004148",
                      version="1.0.0", commit=bv.COMMIT, license="CC0-1.0", publicSnapshot=True,
                      sourceUrl="https://openneuro.org/datasets/ds004148/versions/1.0.0", privacyCleared=True,
                      commercialUseCleared=True, restrictions="none", purpose="local-processing",
                      processingCleared=True, permittedModalities=["eeg"], reviewer="synthetic",
                      reviewedOn=today, expiresOn=today, benchmarkCleared=True, modelTrainingCleared=True,
                      trainingTask="brainvision-state-v1", protocolSha256=bv.digest_bytes(b"{}"),
                      manifestSha256=bv.digest_bytes(b"{}"))
        self.assertEqual(bv.authorize(review, b"{}", b"{}"), ({}, {}))
        for change in [dict(modelTrainingCleared=False), dict(benchmarkCleared=False),
                       dict(manifestSha256=""), dict(protocolSha256=""), dict(commit="f"*40)]:
            with self.assertRaises(ValueError):
                bv.authorize(review | change, b"{}", b"{}")

    def test_export_contract(self):
        js = """import {inventory,buildPlan} from './web/lib/brainvision.mjs';
        console.log(JSON.stringify(inventory.contrasts.map(c=>[c,buildPlan({...c,commit:inventory.commit})])))"""
        pairs = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", js], cwd=ROOT))
        self.assertEqual(len(pairs), 10)
        for row, plan in pairs:
            self.assertEqual(bv.plan_for(row), plan)

    def test_complete_cases_and_test_isolation(self):
        tasks = ("eyesclosed", "eyesopen")
        entries = [f"sub-{i}/ses-{s}/eeg/sub-{i}_ses-{s}_task-{t}_eeg.vhdr"
                   for i in range(60) for s in bv.SESSIONS for t in tasks]
        a, _ = bv.build_subject_splits(entries,"eeg","ds004148",bv.COMMIT,"a"*64,include_brainvision=True)
        records = {(p,s,t):dict(mismatch=False,irregular=False) for p in a for s in bv.SESSIONS for t in tasks}
        records["sub-0","session3",tasks[1]]["mismatch"] = True
        groups, chosen = bv.prepare(records, a, tasks)
        self.assertEqual(len(chosen), 59*6)
        self.assertFalse(any(k[0] == "sub-0" for k in chosen))
        rng = np.random.default_rng(19)
        rows = {k: rng.normal(10*tasks.index(k[2]), 0.1, 12) for k in chosen}
        before = bv.evaluate(rows, groups, tasks)
        self.assertEqual(before["primary"]["accuracy"], 1)
        for p in groups["test"]:
            l, r = [(p,"session3",t) for t in tasks]
            rows[l],rows[r] = rows[r],rows[l]
        after = bv.evaluate(rows, groups, tasks)
        self.assertEqual(after["primary"]["accuracy"], 0)
        for field in ["ridge", "validationScores"]:
            self.assertEqual(before[field], after[field])
        self.assertEqual(before["confusion"]["session1"], after["confusion"]["session1"])

    def test_aggregate_runner_on_generated_split(self):
        # Substitute only review, data source and reader. Exercise all 54 feature
        # extractions, duplicate protection, fitting, inference and serialization.
        tasks = ["eyesclosed", "eyesopen"]
        plan = bv.plan_for(dict(tasks=tasks, candidatePeople=9))
        people = [f"sub-{i}" for i in range(9)]
        groups = {g: people[i*3:i*3+3] for i,g in enumerate(bv.PARTITIONS)}
        chosen = {(p,s,t):dict(stem=f"{p}/{s}/{t}",channels=CHANNELS)
                  for p in people for s in bv.SESSIONS for t in tasks}
        hashes = {r["stem"]+suffix:"a"*64 for r in chosen.values() for suffix in bv.SUFFIXES[:3]}
        cohort = groups,chosen,dict(assignmentHmacSha256="fixed"),set(hashes)
        review = dict(assignmentHmacSha256="fixed",validatorSha256="b"*64)
        rng = np.random.default_rng(23)

        def generated(header, markers, signal, stem, channels):
            f = 10 if stem.startswith("eyesclosed") else 20
            return rng.normal(0,0.5,(4,4000))+10*np.sin(2*np.pi*f*np.arange(4000)/500)

        with (patch.object(bv,"authorize",return_value=(plan,hashes)),
              patch.object(bv,"verify_snapshot",return_value=(ROOT,hashes)),
              patch.object(bv,"cohort",return_value=cohort),
              patch.object(bv,"check_validator"),
              patch.object(bv,"payload",return_value=b""),
              patch.object(bv,"decode",side_effect=generated) as reader):
            args = ROOT, review, b"{}", b"{}", "validator", "b"*64, "a"*64
            result = bv.run(*args)
            self.assertEqual(result["primary"]["pairedTwoSidedP"], 0.25)
            self.assertEqual(result["confusion"]["session3"], [[3,0],[0,3]])
            self.assertNotIn("sub-",json.dumps(result, allow_nan=False))
            reader.side_effect = None
            reader.return_value = generated(None,None,None,"eyesclosed",None)
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                bv.run(*args)
