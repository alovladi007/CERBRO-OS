"""No fitting or private cache. Exercise a serial controller against the public progress record."""
from copy import deepcopy
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import eeg_development_session as op

ORIGINAL = (ROOT/"docs/EEG-REBUILD-RESTORE-PROGRESS.json").read_bytes()
PIN = op.fingerprint(ORIGINAL)


def reseal(doc):
    doc = deepcopy(doc)
    doc.pop("sha256",None)
    doc["sha256"] = op.fingerprint(op.raw(doc))
    return op.raw(doc)+b"\n"


def example():
    doc = op.decode_progress(ORIGINAL, 2)
    new = deepcopy(doc)
    old = doc["folds"][2]
    row = new["folds"][2]
    row["checkpointEpochs"] += 1
    row["completedEpochs"] += 1
    timing = row["timing"]
    timing["blocks"] += 1
    timing["epochsWithTiming"] += 1
    timing["tailGapEpochs"] = 0
    timing["summedBlockMillis"] += 13000
    timing["recordedCpuMillis"] += 9900
    timing["largestRecordedProcessKiB"] = 500000
    new["totals"]["remainingEpochs"] -= 1
    new["totals"]["epochsWithTiming"] += 1
    new["totals"]["checkpointEpochs"] += 1
    receipt = dict(fold=3, prior=op.counters(old), current=op.counters(row), newEpochs=1, complete=False,
                   elapsedMillis=13000, processCpuMillis=9900, peakKiB=500000)
    return doc, new, receipt


def encode(receipt):
    return json.dumps(receipt, sort_keys=True).encode()+b"\n"


class Session(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name).resolve()
        self.training = base/"cache"/"dev.npz"
        self.work = base/"folds"
        self.history = base/"history"
        self.paths = [self.training,self.work,self.history]
        for p in self.training.parent, self.work, self.history:
            p.mkdir(mode=0o700)
        self.training.write_bytes(b"fixture")
        self.training.chmod(0o600)
        for i in range(1,6):
            f = self.work/f"fold-{i}"
            f.mkdir(mode=0o700)
            (f/"checkpoints").mkdir(mode=0o700)

    def args(self, *more):
        return op.parse([*map(str,self.paths),"--progress-sha256",PIN,*more])

    def test_control_limits_and_frozen_code(self):
        for name in op.TOOLS:
            self.assertTrue(op.tool(name).is_file())
        self.assertEqual(self.args().blocks,0)
        self.assertEqual(self.args("--blocks","1","--seconds","60").seconds,60)
        for bad in (("--seconds","60"),("--blocks","1"),("--blocks","25","--seconds","60"),
                    ("--blocks","1","--seconds","1801"),("--memory-mib","1000"),
                    ("--free-mib","191"),("--progress-sha256","A"*64),("--wait","1")):
            with self.subTest(bad=bad),self.assertRaises(ValueError):
                self.args(*bad)

    def test_private_storage_and_exclusive_create(self):
        op.private(self.paths)
        sym = self.work.parent/"alias"
        sym.symlink_to(self.work)
        with self.assertRaises(ValueError):
            op.private([self.training,sym,self.history])
        self.history.chmod(0o755)
        with self.assertRaises(ValueError):
            op.private(self.paths)
        self.history.chmod(0o700)
        op.save(self.history,"first",b"ok")
        with self.assertRaises(FileExistsError):
            op.save(self.history,"first",b"new")
        self.assertEqual((self.history/"first").read_bytes(),b"ok")
        with self.assertRaises(ValueError):
            op.private(self.paths)

    def test_changed_checkpoint_during_admission_prevents_launch(self):
        args = self.args("--blocks","1","--seconds","60")
        initial = op.stamps(args)
        with patch.object(op,"wait_for_room",return_value=(2100,512,2)),patch.object(op.subprocess,"Popen") as runner:
            file = self.work/"fold-5"/"checkpoints"/"new"
            file.write_bytes(b"late")
            file.chmod(0o600)
            with self.assertRaises(ValueError):
                op.execute(args,"train",1,3,initial)
            runner.assert_not_called()
            self.assertFalse(list(self.history.iterdir()))

    def test_memory_space_and_oom_must_be_stable(self):
        good = (2200,600,10)
        admit = lambda samples: op.admission(samples,2048,512)
        self.assertTrue(admit([good]*6))
        self.assertFalse(admit([good]*5))
        for bad in [(2047,600,10),(2200,511,10),(2200,600,9)]:
            self.assertFalse(admit([bad]+[good]*5))
            self.assertTrue(admit([bad]+[good]*6))

    def test_public_pause_and_terminal_priority(self):
        doc = op.decode_progress(ORIGINAL,2)
        self.assertEqual(op.select_fold(doc),3)
        doc["folds"][3]["checkpointEpochs"] = 40
        self.assertEqual(op.select_fold(doc),4)
        for row in doc["folds"]:
            row["fits"] = 20
        with self.assertRaises(ValueError):
            op.select_fold(doc)
        doc["totals"]["candidateForJoin"] = True
        self.assertIsNone(op.select_fold(doc))

    def test_reject_drift_and_false_completion(self):
        for data,status in ((ORIGINAL,0),(ORIGINAL,1),(ORIGINAL+b"\n",2),
                            (ORIGINAL.replace(b'"fits":20',b'"fits":19',1),2)):
            with self.assertRaises(ValueError):
                op.decode_progress(data,status)
        for field, key, value in (("totals","sameEpochGaps",1),("totals","remainingEpochs",0),
                                  ("binding","plan","0"*40),("binding","blockSha256","0"*64)):
            doc = json.loads(ORIGINAL)
            doc[field][key] = value
            with self.assertRaises(ValueError):
                op.decode_progress(reseal(doc),2)
        doc = json.loads(ORIGINAL)
        doc["folds"][0]["timing"]["finalReceipt"] = False
        with self.assertRaises(ValueError):
            op.decode_progress(reseal(doc),2)

    def test_exactly_one_fold_and_one_cost_record(self):
        a,b,r = example()
        self.assertEqual(op.reconcile(a,b,3,encode(r),1),r)
        for key,value in (("newEpochs",2),("peakKiB",1),("complete",True),("fold",4),("prior",{}),
                          ("processCpuMillis",9000),("elapsedMillis",14500),("extra",None)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                op.reconcile(a,b,3,encode(dict(r,**{key:value})),1)
        for key in ("blocks","epochsWithTiming","epochsWithoutTiming","tailGapEpochs"):
            changed = deepcopy(b)
            changed["folds"][2]["timing"][key] += 1
            with self.assertRaises(ValueError):
                op.reconcile(a,changed,3,encode(r),1)
        b["folds"][3]["timing"]["blocks"] += 1
        with self.assertRaises(ValueError):
            op.reconcile(a,b,3,encode(r),1)

    def test_read_only_default_and_wrong_start(self):
        args = self.args()
        args.progress_sha256 = "1"*64
        with patch.object(op,"execute",return_value=(ORIGINAL,2)) as run,self.assertRaises(ValueError):
            op.session(args)
        self.assertEqual(run.call_count,1)
        self.assertFalse(list(self.history.iterdir()))
        with patch.object(op,"execute",return_value=(ORIGINAL,2)) as run:
            summary = op.session(self.args())
        self.assertEqual(run.call_count,1)
        self.assertEqual(summary["stoppedAt"],"inspection-only")
        self.assertEqual(summary["plannedFold"],3)
        self.assertEqual(summary["scoredPeople"],0)
        self.assertFalse(summary["independentValidation"])

    def test_one_verified_block_is_bound_to_both_inspections(self):
        a,b,r = example()
        events = [(ORIGINAL,2),(encode(r),1),(reseal(b),2)]
        with patch.object(op,"execute",side_effect=events) as run:
            result = op.session(self.args("--blocks","1","--seconds","60"))
        self.assertEqual([c.args[1] for c in run.call_args_list],["inspect","train","inspect"])
        self.assertEqual(run.call_args_list[1].args[3],3)
        self.assertEqual(result["stoppedAt"],"block-budget")
        self.assertEqual(result["remainingEpochs"],804)
        self.assertEqual(result["remainingFits"],21)
        self.assertEqual(result["blocks"],[dict(before=PIN,after=op.fingerprint(reseal(b)),receipt=r)])
        self.assertEqual(json.loads((self.history/"001-verified.json").read_bytes()),result["blocks"][0])
        self.assertEqual(json.loads((self.history/"summary.json").read_bytes()),result)

    def test_unavailable_after_training_withholds_summary(self):
        events = [(ORIGINAL,2),(encode(example()[2]),1),None]
        with patch.object(op,"execute",side_effect=events),self.assertRaises(ValueError):
            op.session(self.args("--blocks","1","--seconds","60"))
        self.assertFalse((self.history/"summary.json").exists())

    def test_immutable_child_log_and_no_unrequested_initialization(self):
        args = self.args("--blocks","1","--seconds","60")
        launch = []
        def child(cmd, **kw):
            launch.append(cmd)
            kw["stdout"].write(encode(example()[2]))
            return type("Finished", (), {"returncode":1,"poll":lambda _:1})()
        with patch.object(op,"wait_for_room",return_value=(2300,800,1)),patch.object(op.subprocess,"Popen",child):
            data, code = op.execute(args,"train",1,3,op.stamps(args))
            with self.assertRaises(FileExistsError):
                op.execute(args,"train",1,3,op.stamps(args))
        self.assertEqual(code,1)
        self.assertEqual(data,encode(example()[2]))
        self.assertEqual(len(launch),1)
        self.assertNotIn("--initialize",launch[0])
        self.assertEqual(launch[0][-3:],["3","--seconds","60"])
        exit_record = json.loads((self.history/"001-train-exit.json").read_bytes())
        self.assertEqual(exit_record["processExit"],1)
        self.assertIsNone(exit_record["stopReason"])

    def test_resource_abort_keeps_exit_and_withholds_credit(self):
        class Busy:
            returncode = None
            def poll(self):
                return self.returncode
            def terminate(self):
                self.returncode = -15
            def wait(self,timeout):
                return self.returncode
        args = self.args()
        with patch.object(op,"wait_for_room",return_value=(2400,900,1)), \
             patch.object(op,"headroom",return_value=(900,800,2)), \
             patch.object(op.subprocess,"Popen",return_value=Busy()),self.assertRaises(ValueError):
            op.session(args)
        exited = json.loads((self.history/"000-inspect-exit.json").read_bytes())
        self.assertEqual(exited["stopReason"],"resource-stop")
        self.assertEqual(exited["processExit"],-15)
        self.assertFalse((self.history/"summary.json").exists())

    def test_checkpoint_finalization_without_an_epoch_is_not_an_extra_fit(self):
        a,b,r = example()
        initial,final = a["folds"][2],b["folds"][2]
        initial.update(checkpointEpochs=40,completedEpochs=680)
        final.update(checkpointEpochs=0,completedEpochs=680,fits=17,checkpoint=None)
        final["timing"]["epochsWithTiming"] = initial["timing"]["epochsWithTiming"]
        r.update(prior=op.counters(initial),current=op.counters(final),newEpochs=0)
        self.assertEqual(op.reconcile(a,b,3,encode(r),1)["newEpochs"],0)
        final["fits"] = 18
        r.update(current=op.counters(final))
        with self.assertRaises(ValueError):
            op.reconcile(a,b,3,encode(r),1)

    def test_no_launch_is_not_an_inspection(self):
        with patch.object(op,"execute",return_value=None):
            result = op.session(self.args())
        self.assertEqual(result["stoppedAt"],"no-admission")
        self.assertIsNone(result["latestProgressSha256"])
        self.assertEqual(result["blocks"],[])


if __name__ == "__main__":
    unittest.main()
