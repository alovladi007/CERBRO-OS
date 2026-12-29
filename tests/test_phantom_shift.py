"""Numerical controls for the second head-phantom analysis. No network or kit code execution."""
from hashlib import sha256
from io import BytesIO
import json
from math import fsum, sqrt
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import phantom_shift as study
from phantom_shift import np, WINDOW, LENGTH, LAG

RELEASE = ROOT/"docs/PHANTOM-SHIFT-RESULTS.json"


def fixture():
    rng = np.random.default_rng(19)
    inputs = rng.normal(size=(LENGTH,21))
    weights = rng.normal(size=(11,4))
    weights[0] = [-15500,12400,-400,1300]
    measured = inputs[:,:10] @ weights[1:]+weights[0]
    return inputs,measured,weights


def encoded(**overrides):
    arrays = dict(source=np.zeros((LENGTH,21),dtype="<f8"),measured_uV=np.zeros((LENGTH,4),dtype="<f4"),
                  time_s=np.arange(LENGTH)/512,marker_sample=np.array(17,dtype="<i8"))
    arrays.update(overrides)
    buffer = BytesIO()
    np.savez_compressed(buffer,**arrays)
    return buffer.getvalue()


def mock_model(limit=0.):
    return study.Model(np.zeros((11,4)),np.ones(4),np.ones(4),np.ones(4),np.full(4,10.),limit)


class PhantomShift(unittest.TestCase):
    def test_digest_gate_before_member_access_and_array_format(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(study,"ZipFile") as reader:
            bad = Path(tmp)/"fake.zip"
            with bad.open("wb") as stream:
                stream.truncate(6698203)
            with self.assertRaisesRegex(ValueError,"digest mismatch"):
                study.read_kit(bad)
            reader.assert_not_called()
        inputs,outputs = study.decode(encoded())
        self.assertEqual(inputs.shape,(15360,21))
        self.assertEqual(outputs.shape,(15360,4))
        for changes in [dict(time_s=np.arange(LENGTH)/256),dict(marker_sample=np.array(-1)),
                        dict(marker_sample=np.array(None,dtype=object)),dict(unexpected=np.array([1])),
                        dict(source=np.zeros((LENGTH,20))),dict(measured_uV=np.zeros((LENGTH,4))),
                        dict(measured_uV=np.full((LENGTH,4),np.nan,dtype="<f4"))]:
            with self.assertRaises(ValueError):
                study.decode(encoded(**changes))

    def test_fit_uses_only_brain_and_all_eyes_limits_freeze(self):
        x,signal,weights = fixture()
        eyes = signal + [2100,300,-180,700]
        model = study.fit((x,signal),(x.copy(),eyes))
        np.testing.assert_allclose(model.weights,weights,atol=1e-7)
        np.testing.assert_allclose(model.raw,[2100,300,180,700],atol=1e-7)
        np.testing.assert_allclose(model.adjusted,0,atol=1e-7)
        for array in (model.weights,model.raw,model.adjusted,model.legacy,model.dc):
            with self.assertRaises(ValueError):
                array.fill(1.)
        other = x.copy()
        other[0,20] += 1
        with self.assertRaisesRegex(ValueError,"differs"):
            study.fit((x,signal),(other,eyes))
        blank = np.zeros_like(x)
        with self.assertRaisesRegex(ValueError,"rank deficient"):
            study.fit((blank,signal),(blank,eyes))

    def test_offset_is_fixed_at_startup_and_strict_excess_counts(self):
        x = np.zeros((LENGTH,4))
        measurements = np.full_like(x,9.)
        measurements[WINDOW:] += 1
        measurements[-1,2] += 0.001
        out = study.transfer(x,measurements,mock_model())
        self.assertEqual(out["startupOffsetUv"],[9]*4)
        self.assertEqual(out["raw"]["excess"],51200)
        self.assertEqual(out["adjusted"]["excess"],1)
        self.assertEqual(out["adjusted"]["channelExcess"],[0,0,1,0])
        self.assertEqual(out["adjusted"]["windowExcess"],[0,0,0,0,1])
        self.assertAlmostEqual(out["adjusted"]["rmseUv"],sqrt((51199+1.001**2)/51200))
        self.assertAlmostEqual(study.percentile(np.arange(101)[:,None])[0],99.)

    def test_injection_exact_lag_no_wrap_and_no_mutation(self):
        _,signals,_ = fixture()
        untouched = signals.copy()
        for kind,cols in study.FAULTS:
            result = study.inject(signals,kind,cols)
            np.testing.assert_array_equal(signals,untouched)
            np.testing.assert_array_equal(result[:2*WINDOW],signals[:2*WINDOW])
            np.testing.assert_array_equal(result[5*WINDOW:],signals[5*WINDOW:])
            for j in range(4):
                if j not in cols:
                    np.testing.assert_array_equal(result[:,j],signals[:,j])
            i = cols[0]
            if kind=="delay":
                np.testing.assert_array_equal(result[5120:12800,i],signals[5104:12784,i])
            if kind=="swap":
                j = cols[1]
                mean = signals[:WINDOW].mean(axis=0)
                self.assertAlmostEqual(result[5120,j]-mean[j],signals[5120,i]-mean[i])
        with self.assertRaises(ValueError):
            study.inject(signals,"delay",(4,))

    def test_all_templates_isolate_generated_faults_and_hold_clean_windows(self):
        _,signals,_ = fixture()
        result = study.stress(signals,signals,mock_model())
        self.assertEqual(result["unmodified"]["dc"],0)
        self.assertEqual(result["unmodified"]["shape"],0)
        self.assertEqual(result["scenarios"],22)
        for family in result["families"].values():
            self.assertEqual(family["exact"],family["windows"])
            self.assertEqual(family["newExact"],family["windows"])
        self.assertEqual(result["unchangedOutsideWindows"],44)
        self.assertEqual(result["unchangedPersistentBiasWindows"],20)

    def test_no_flags_at_limit_and_dc_is_distinct_from_shape(self):
        _,x,_ = fixture()
        shifted = study.inject(x,"delay",(2,))
        current = study.candidate_scores(x,shifted,2*WINDOW)
        self.assertGreater(current.max(),0)
        self.assertEqual(study.diagnose(x,shifted,mock_model(current.max()))[1][0],"none")
        self.assertEqual(study.diagnose(x,shifted,mock_model())[1][:2],("delay",(2,)))
        for i,(kind,cols) in enumerate(study.DYNAMIC):
            self.assertAlmostEqual(study.scalar_score(x,shifted,2*WINDOW,kind,cols),current[i],places=6)
        self.assertEqual(study.verdict(("step",(1,)),("none",(),(1,2))),"wrongChannels")
        self.assertEqual(study.verdict(("swap",(1,2)),("delay",(1,),())),"wrongClass")
        self.assertEqual(study.verdict(("gain",(2,)),("none",(),(2,))),"missed")
        self.assertEqual(study.verdict(("step",(2,)),("flat",(1,),(2,))),"exact")

    def test_provenance_and_public_counts_without_private_inputs(self):
        raw = RELEASE.read_bytes()
        self.assertEqual(sha256(raw).hexdigest(),"22574c8c32da93210cbb88aeca860881095c9732746a5334f5f9ae9638863edf")
        r = json.loads(raw)
        self.assertEqual(r["protocolCommit"],study.PUBLISHED)
        self.assertEqual(r["protocolSha256"],sha256((ROOT/"docs/PHANTOM-SHIFT-PLAN.md").read_bytes()).hexdigest())
        self.assertEqual(r["scriptSha256"],sha256(Path(study.__file__).read_bytes()).hexdigest())
        self.assertEqual(r["archiveSha256"],study.ARCHIVE)
        self.assertEqual(r["memberSha256"],study.MEMBERS)
        self.assertEqual(r["measuredSamples"],3*4*LENGTH)
        self.assertEqual(r["comparisonSamplesPerCondition"],(LENGTH-WINDOW)*4)
        self.assertEqual(r["diagnosticFramesPerWindow"],WINDOW-LAG)
        self.assertEqual(r["original"]["excess"],[LENGTH]*4)
        for condition in r["transfer"].values():
            for name in ("raw","adjusted"):
                x = condition[name]
                self.assertEqual(x["excess"],sum(x["windowExcess"]))
                self.assertEqual(x["excess"],sum(x["channelExcess"]))
                for values in (x["channelRmseUv"],x["windowRmseUv"]):
                    self.assertAlmostEqual(x["rmseUv"],sqrt(fsum(v*v for v in values)/len(values)))
        family = r["stress"]["families"]
        self.assertEqual(sum(row["windows"] for row in family.values()),66)
        for row in family.values():
            self.assertEqual(row["exact"]+row["missed"]+row["wrongChannels"]+row["wrongClass"],row["windows"])
        self.assertEqual(family["step"]["wrongChannels"],12)

    @unittest.skipUnless(os.getenv("PHANTOM_SHIFT_KIT"),"optional private public replay kit")
    def test_verified_real_kit_replay_and_scalar_rmse(self):
        kit = Path(os.environ["PHANTOM_SHIFT_KIT"])
        result = study.study(kit)
        reference = json.loads(RELEASE.read_bytes())
        self.assertEqual(result["stress"],reference["stress"])
        self.assertEqual(result["original"],reference["original"])
        for k,limit in result["limits"].items():
            np.testing.assert_allclose(limit,reference["limits"][k],rtol=0,atol=1e-6)
        raw,report = study.read_kit(kit)
        weights = report["frozen_model"]["weights"]
        for condition in ("Brain","Eyes","Walking"):
            source,signal = study.decode(raw[condition+".npz"])
            expected = reference["transfer"][condition]
            for j in range(4):
                # Compare independent scalar predictions using the published coefficients.
                errors = [float(signal[t,j])-weights[0][j]-fsum(float(source[t,k])*weights[k+1][j]
                          for k in range(10)) for t in range(LENGTH)]
                offset = fsum(errors[:WINDOW])/WINDOW
                self.assertAlmostEqual(offset,expected["startupOffsetUv"][j],places=5)
                for name,remove in (("raw",0.),("adjusted",offset)):
                    limit = result["limits"][name+"Uv"][j]
                    abs_errors = [abs(e-remove) for e in errors[WINDOW:]]
                    rmse = sqrt(fsum(v*v for v in abs_errors)/len(abs_errors))
                    self.assertAlmostEqual(rmse,expected[name]["channelRmseUv"][j],places=5)
                    self.assertEqual(sum(v>limit for v in abs_errors),expected[name]["channelExcess"][j])


if __name__=="__main__":
    unittest.main()
