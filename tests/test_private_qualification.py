"""Only generated input names and private temporary directories. No studies or credentials."""
import contextlib
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import private_qualification as checks


def example():
    return {"groups": {"python": ["tests/test_generated.py", "tests/test_second.py"], "encoder": []},
            "optionalMethods": {"test_generated.Synthetic.test_accept": ["CHB_ANNOTATIONS_DIR", "CHB_SIGNAL_DIR"],
                                "test_second.Example.test_only": ["CEREBRO_EPI_WATER_CACHE"]}}


class PrivateQualification(unittest.TestCase):
    def test_reviewed_selection_binds_public_code_order_and_gates_before_input_lookup(self):
        def invoke(args):
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                status = checks.main(args)
            return status, json.loads(output.getvalue())

        catalog = example()
        single = ["--suite", "test_second", "--input", "CEREBRO_EPI_WATER_CACHE"]
        other = ["--suite", "test_generated", "--input", "CHB_SIGNAL_DIR", "--input", "CHB_ANNOTATIONS_DIR"]
        with TemporaryDirectory() as temp, patch.object(checks, "ROOT", Path(temp)), \
                patch.object(checks.qualification, "discover", return_value=catalog), \
                patch.object(checks, "inputs_for", side_effect=AssertionError("unexpected input access")) as lookup:
            tests = Path(temp)/"tests"
            tests.mkdir()
            for name in ("test_generated", "test_second"):
                (tests/(name+".py")).write_text("# reviewed code\n")
            status, listed = invoke(["--list"])
            self.assertEqual(status, 0)
            status, preview = invoke(single+["--preview"])
            self.assertEqual(status, 0)
            approved = preview["selectionSha256"]
            self.assertEqual(approved, checks.digest(preview["selection"]))
            self.assertEqual(approved, next(x for x in listed if x["suite"] == "test_second")["selectionSha256"])
            self.assertNotIn(temp, json.dumps(preview))
            self.assertEqual(invoke(single+["--preview", "--expect-selection", approved]), (0, preview))
            combined = invoke(single+other+["--preview"])[1]["selectionSha256"]
            self.assertNotEqual(combined, approved)
            self.assertNotEqual(combined, invoke(other+single+["--preview"])[1]["selectionSha256"])
            mismatch = 2, {"ok": False, "status": "selection-mismatch"}
            bound = single+["--expect-selection", approved, "--regression-python", sys.executable]
            self.assertEqual(invoke(single+["--expect-selection", "/private-generated"]), mismatch)
            added = "test_second.Example.test_new"
            catalog["optionalMethods"][added] = ["CEREBRO_EPI_WATER_CACHE"]
            self.assertEqual(invoke(bound), mismatch)
            del catalog["optionalMethods"][added]
            (tests/"test_second.py").write_text("# revised code\n")
            self.assertEqual(invoke(bound), mismatch)
            lookup.assert_not_called()

    def test_exact_opt_in_cannot_silently_expand_from_a_name_or_the_environment(self):
        entries = checks.inventory(example())
        selected = checks.choose(entries, ["test_generated"], ["CHB_SIGNAL_DIR", "CHB_ANNOTATIONS_DIR"])
        self.assertEqual(selected, [("test_generated.Synthetic.test_accept", ("CHB_ANNOTATIONS_DIR", "CHB_SIGNAL_DIR"))])
        for suites, inputs in [([], []), (["all"], ["CHB_ANNOTATIONS_DIR"]),
                               (["test_generated"], ["CHB_ANNOTATIONS_DIR"]),
                               (["test_second"], ["CEREBRO_EPI_WATER_CACHE", "CHB_SIGNAL_DIR"]),
                               (["test_second"]*2, ["CEREBRO_EPI_WATER_CACHE"]),
                               (["test_second"], ["CEREBRO_EPI_WATER_CACHE"]*2)]:
            with self.assertRaises(checks.Invalid):
                checks.choose(entries, suites, inputs)
        for keys in [["NEW_INPUT"], ["PHANTOM_NPZ"], ["CHB_SIGNAL_DIR", "CEREBRO_ANEURYSM_CACHE"]]:
            bad = example()
            bad["optionalMethods"]["test_generated.Synthetic.test_accept"] = keys
            with self.assertRaises(checks.Invalid):
                checks.inventory(bad)

    def test_environment_and_interpreter_pins(self):
        self.assertTrue(all(checks.ROUTES[k] == "regression" for k in
                            ("CEREBRO_ANEURYSM_CACHE", "CEREBRO_EPI_WATER_CACHE", "DS007558_METADATA",
                             "CEREBRO_DALLAS_CACHE", "CEREBRO_CAMRI_DIR", "CEREBRO_CAMRI_DENO")))
        self.assertTrue(all(checks.ROUTES[k] == "encoder" for k in
                            ("CEREBRO_CONTRAST_CACHE", "PHANTOM_SHIFT_KIT", "CHB_SIGNAL_DIR", "STATE_REPLAY_DIR",
                             "CEREBRO_NEONATAL_CACHE", "CEREBRO_IVYGAP_ZIP", "CEREBRO_CORK_SUMMARIES", "CEREBRO_SLEEP_CACHE")))
        self.assertEqual(set(checks.ROUTES), checks.qualification.REPLAY)
        config = checks.child_env({"CHB_ANNOTATIONS_DIR": "generated"}, "scratch", None)
        self.assertTrue(all(config[k] == "1" for k in checks.THREADS))
        for key in ("CHB_SIGNAL_DIR", "NODE_OPTIONS", "PYTHONPATH", "SSH_AUTH_SOCK", "LD_PRELOAD", "GITHUB_TOKEN"):
            self.assertNotIn(key, config)
        with patch.object(checks.platform, "python_version", return_value="3.12.16"), \
                patch.object(checks, "version", side_effect=checks.PINS["regression"].__getitem__), \
                patch.object(checks.subprocess, "check_output", return_value=b"v22.0.0\n"):
            self.assertIsNone(checks.check_runtime("regression", {"CEREBRO_EPI_WATER_CACHE"}))
            self.assertEqual(checks.check_runtime("encoder", {"CHB_SIGNAL_DIR"}), "package-version")
            self.assertEqual(checks.check_runtime("regression", {"CEREBRO_ANEURYSM_CACHE"}), "node-version")

    def test_invalid_arguments_and_missing_inputs_never_echo_private_strings(self):
        for args in [["--suite", "/private-generated"], ["--suite", "test_second", "--input", "/private-generated"],
                     ["--suite", "test_second", "--timeout", "/private-generated"], ["--unknown=/private-generated"]]:
            output = io.StringIO()
            with patch.object(checks.qualification, "discover", return_value=example()), \
                    contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
                self.assertEqual(checks.main(args), 2)
            self.assertEqual(json.loads(output.getvalue()), {"ok":False, "status":"invalid-selection-or-discovery"})
        report = checks.run([("test_missing.Data.test_only", ["CHB_ANNOTATIONS_DIR"])], {},
                            {"CHB_ANNOTATIONS_DIR": "/private-generated/missing"}, None)
        self.assertFalse(report["ok"])
        self.assertEqual(report["methods"][0]["status"], "missing-or-unsafe-input")
        self.assertNotIn("private-generated", json.dumps(report))

    def test_disallowed_input_paths(self):
        with TemporaryDirectory() as scratch:
            path = Path(scratch)
            kit = path/"generated"
            kit.write_bytes(b"generated")
            alias = path/"alias"
            alias.symlink_to(kit)
            for key in ("PHANTOM_SHIFT_KIT", "CEREBRO_IVYGAP_ZIP", "CEREBRO_CAMRI_DENO", "CEREBRO_CORK_SUMMARIES"):
                valid = {key: str(kit)}
                self.assertEqual(checks.inputs_for([key], valid), valid)
                for bad in (path, alias):
                    with self.assertRaises(checks.Invalid):
                        checks.inputs_for([key], {key:str(bad)})
            for key, value in [("STATE_REPLAY_DIR", kit), ("STATE_REPLAY_DIR", checks.ROOT),
                               ("CEREBRO_DALLAS_CACHE", kit), ("CEREBRO_CAMRI_DIR", kit)]:
                with self.assertRaises(checks.Invalid):
                    checks.inputs_for([key], {key:str(value)})

    def test_synthetic_children_use_real_entry_point_and_private_verdict_pipe(self):
        # In a release runtime the generated cases run, including child process and sibling imports.
        # Other CI environments must reject incompatible pins before running a test.
        profile = "encoder" if checks.check_runtime("encoder", []) is None else "regression"
        flag = "STATE_REPLAY_DIR" if profile == "encoder" else "CEREBRO_EPI_WATER_CACHE"
        runtime_problem = checks.check_runtime(profile, [])
        with TemporaryDirectory() as scratch:
            root = Path(scratch)
            for name in ("tests","scripts","private-generated-input"):
                (root/name).mkdir()
            (root/"scripts/fixture_sibling.py").write_text("value = 7\n")
            (root/"scripts/fixture_child.py").write_text(
                "import os,sys\nassert sys.flags.isolated and sys.dont_write_bytecode\n"
                "assert os.environ['OMP_NUM_THREADS']=='1' and 'UNRELATED' not in os.environ\n")
            (root/"tests/test_generated.py").write_text(GENERATED.replace("GATE_NAME", flag))
            source = {flag:str(root/"private-generated-input"), "UNRELATED":"PRIVATE",
                      "CHB_ANNOTATIONS_DIR":"UNREQUESTED"}
            expected = {"accept":"passed", "skipped":"skipped", "bad":"failed", "exception":"test-error",
                        "silent":"unexpected-result", "absent":"no-exact-test", "blocked":"blocked-operation"}
            if runtime_problem:
                expected = {"accept":runtime_problem}
            selected = [("test_generated.Synthetic.test_"+key, [flag]) for key in expected]
            record = checks.selection(selected, root)
            result = checks.run(selected, {profile:sys.executable}, source, None, 30, root, record)
            self.assertEqual([item["status"] for item in result["methods"]], list(expected.values()))
            self.assertFalse(result["ok"])
            self.assertEqual(result["selectedMethods"], len(selected))
            self.assertTrue(all(row["wallMillis"] > 0 and row["peakKiB"] > 0 for row in result["methods"]))
            for private in (scratch, "private-generated-input", "MUST-NOT-PRINT"):
                self.assertNotIn(private, json.dumps(result))
            for field in ("testSha256", "runnerSha256", "discoverySha256"):
                changed = checks.selection(selected[:1], root)
                (changed["methods"][0] if field == "testSha256" else changed)[field] = "0"*64
                stale = checks.run(selected[:1], {profile:sys.executable}, source, None, 30, root, changed)
                self.assertEqual(stale["outcomes"], {"source-changed":1})
            if not runtime_problem:
                self.assertEqual(result["skipped"], 1)
                success = checks.run(selected[:1], {profile:sys.executable}, source, None, 30, root)
                self.assertTrue(success["ok"])
                self.assertEqual(success["passed"], 1)
                self.assertEqual(success["methods"][0]["runtime"], profile)
                slow = [("test_generated.Synthetic.test_sleep", [flag])]
                self.assertEqual(checks.run(slow, {profile:sys.executable}, source, None, 1, root)
                                 ["outcomes"], {"timeout":1})


GENERATED = r"""
import os, subprocess, sys, unittest
from pathlib import Path
import fixture_sibling

class Synthetic(unittest.TestCase):
    @unittest.skipUnless(os.getenv("GATE_NAME"), "missing gate")
    def test_accept(self):
        print("MUST-NOT-PRINT",os.getenv("GATE_NAME"))
        print("MUST-NOT-PRINT",file=sys.stderr)
        self.assertTrue(Path(os.environ["GATE_NAME"]).is_dir())
        self.assertNotIn("CHB_ANNOTATIONS_DIR", os.environ)
        self.assertNotIn("UNRELATED", os.environ)
        self.assertEqual(len(os.sched_getaffinity(0)),1)
        self.assertEqual(fixture_sibling.value,7)
        subprocess.run([sys.executable,"-I","-B",str(Path.cwd()/"scripts/fixture_child.py")],check=True)

    @unittest.skip("MUST-NOT-PRINT")
    def test_skipped(self):
        pass

    def test_bad(self):
        self.fail("MUST-NOT-PRINT")

    def test_exception(self):
        raise ValueError("MUST-NOT-PRINT")

    def test_silent(self):
        os._exit(0)

    def test_sleep(self):
        import time
        time.sleep(20)

    def test_blocked(self):
        try:
            sys.audit("socket.connect",None, None)  # Generated audit event, no socket.
        except PermissionError:
            pass

    def test_unrequested(self):
        self.fail("Unrelated test ran")
"""


if __name__ == "__main__":
    unittest.main()
