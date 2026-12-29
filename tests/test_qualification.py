"""No application code, real inputs, browser or installed ML packages needed."""
import ast
import contextlib
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import qualification as q


class Qualification(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.tests = self.root / "tests"
        self.tests.mkdir()
        suite = self.root / "integrations" / "demo"
        suite.mkdir(parents=True)
        (suite / "demo.test.mjs").touch()
        (self.tests / "a.test.mjs").touch()
        self.package("tests/*.test.mjs integrations/*/*.test.mjs")
        self.unit = self.tests / "test_example.py"
        self.unit.write_text("""
raise RuntimeError("discovery must not import this file")
class Example(unittest.TestCase):
    def test_local(self): pass
    @unittest.skipUnless(os.getenv("CHB_ANNOTATIONS_DIR"), "local cache")
    def test_replay(self): pass
""")
        (self.tests / "test_encoder.py").write_text("""
@unittest.skipUnless(importlib.util.find_spec("torch"), "local runtime")
class Encoder(unittest.TestCase):
    def test_fit(self): pass
""")
        (self.tests / "local-browser.py").write_text('if os.getenv("PHANTOM_NPZ"): pass')
        (self.tests / "phantom-review-browser.py").write_text('recording = os.environ["PHANTOM_NPZ"]')

    def package(self, patterns):
        data = {"scripts": {"test": "node --test " + patterns}}
        (self.root / "package.json").write_text(json.dumps(data))

    def test_static_discovery_separates_replay_options_and_runtime(self):
        result = q.discover(self.root)
        groups = result["groups"]
        self.assertEqual(groups["browser"], ["tests/local-browser.py"])
        self.assertEqual(groups["external"], ["tests/phantom-review-browser.py"])
        self.assertEqual(result["browserOptions"], {"tests/local-browser.py": ["PHANTOM_NPZ"]})
        self.assertEqual(groups["python"], ["tests/test_example.py"])
        self.assertEqual(groups["encoder"], ["tests/test_encoder.py"])
        self.assertEqual(result["optionalMethods"], {"test_example.Example.test_replay": ["CHB_ANNOTATIONS_DIR"]})
        self.assertEqual(result["methodIds"]["tests/test_example.py"],
                         ["test_example.Example.test_local", "test_example.Example.test_replay"])
        self.assertEqual(len(groups["node"]), 2)
        self.assertTrue(q.needs_encoder(ast.parse("def fit():\n    import torch.nn as nn")))
        self.assertFalse(q.needs_encoder(ast.parse("assert 'torch' not in sys.modules")))
        with self.assertRaisesRegex(ValueError, "Unavailable"):
            q.run(result, "external")

    def test_unrecognized_or_ungated_inputs_fail_the_audit(self):
        for statement in ('os.getenv("NEW_INPUT")', 'os.environ[key]', 'os.environ["STATE_REPLAY_DIR"]'):
            self.unit.write_text(f"class Tests(unittest.TestCase):\n    def test_local(self): {statement}")
            with self.assertRaisesRegex(ValueError, "environment key|input gates"):
                q.discover(self.root)
        self.unit.write_text("class Empty(unittest.TestCase): pass")
        with self.assertRaisesRegex(ValueError, "No routine"):
            q.discover(self.root)

    def test_original_sleep_numerics_take_precedence_over_import_detection(self):
        source = "class Blocks(unittest.TestCase):\n    def test_acquire(self): runner.run()"
        self.assertFalse(q.needs_encoder(ast.parse(source)))
        for name in ("test_sleep_continue.py", "test_sleep_context_budget.py", "test_sleep_channels.py"):
            (self.tests / name).write_text(source)
        groups = q.discover(self.root)["groups"]
        self.assertIn("tests/test_sleep_continue.py", groups["encoder"])
        self.assertIn("tests/test_sleep_context_budget.py", groups["encoder"])
        self.assertNotIn("tests/test_sleep_continue.py", groups["python"])
        self.assertIn("tests/test_sleep_channels.py", groups["python"])

    def test_unknown_test_names_and_linked_files_cannot_disappear(self):
        for name in ("test-new.py", "new.spec.mjs", "quarantined.py"):
            file = self.tests / name
            file.touch()
            with self.assertRaisesRegex(ValueError, "Unclassified"):
                q.discover(self.root)
            file.unlink()
        (self.tests / "test_copy.py").symlink_to(self.unit)
        with self.assertRaisesRegex(ValueError, "link"):
            q.discover(self.root)

    def test_missing_and_duplicate_node_patterns_are_errors(self):
        for patterns in ("tests/*.test.mjs", "tests/*.test.mjs tests/*.test.mjs integrations/*/*.test.mjs"):
            self.package(patterns)
            with self.assertRaisesRegex(ValueError, "omit or duplicate"):
                q.discover(self.root)

    def test_requirements_changing_between_conditional_and_mandatory_need_review(self):
        for file, replacement in [("local-browser.py", 'path = os.environ["PHANTOM_NPZ"]'),
                                  ("phantom-review-browser.py", 'path = os.getenv("PHANTOM_NPZ")')]:
            path = self.tests / file
            before = path.read_text()
            path.write_text(replacement)
            with self.assertRaisesRegex(ValueError, "required test inputs"):
                q.discover(self.root)
            path.write_text(before)

    def test_child_settings_cannot_opt_into_real_files(self):
        source = {key: "ignored" for key in q.REPLAY | q.BROWSER_OPTIONS | {"SHOT", "PYTHONPATH", "NODE_OPTIONS"}}
        source["CHROMIUM_BIN"] = "/test/chromium"
        for group in q.RUNNABLE:
            env = q.child_env(group, source)
            self.assertNotIn("ignored", env.values())
            self.assertEqual(env["OPENBLAS_NUM_THREADS"], "1")
            if group == "browser":
                self.assertEqual(env["CHROMIUM_EXECUTABLE"], source["CHROMIUM_BIN"])
            else:
                self.assertNotIn("CHROMIUM_BIN", env)

    def test_runtime_requires_real_execution_and_only_the_declared_skips(self):
        class Example(unittest.TestCase):
            def test_local(self):
                pass

            @unittest.skip("fixture unavailable")
            def test_disabled(self):
                pass

        def execute(*names):
            suite = unittest.TestSuite(Example(name) for name in names)
            return unittest.TextTestRunner(stream=io.StringIO()).run(suite)

        expected = [Example("test_disabled").id()]
        result = execute("test_local", "test_disabled")
        q.check_result(result, expected)
        for run, allowed in [(result, []), (execute("test_local"), expected), (execute(), []),
                             (execute("test_disabled"), expected)]:
            with self.assertRaises(ValueError):
                q.check_result(run, allowed)

    def test_duplicate_declarations_and_uncollected_free_functions_stop_discovery(self):
        for source in ("class One:\n def test_a(self): pass\n def test_a(self): pass",
                       "class One:\n def test_a(self): pass\nclass One:\n def test_b(self): pass",
                       "class One:\n def test_a(self): pass\ndef test_hidden(): pass"):
            self.unit.write_text(source)
            with self.assertRaisesRegex(ValueError, "Duplicate|Module-level"):
                q.discover(self.root)

    def test_composed_gates_and_prelaunch_file_changes(self):
        before = self.unit.read_text()
        self.unit.write_text(before.replace("    def test_replay", '    @unittest.skipUnless('
                                            'os.getenv("CHB_SIGNAL_DIR"), "signals")\n    def test_replay'))
        result = q.discover(self.root)
        self.assertEqual(result["optionalMethods"]["test_example.Example.test_replay"],
                         ["CHB_ANNOTATIONS_DIR", "CHB_SIGNAL_DIR"])
        with patch.object(q, "ROOT", self.root):
            q.unchanged(result, "tests/test_example.py")
            self.unit.write_text(before)
            with self.assertRaisesRegex(ValueError, "source changed"):
                q.unchanged(result, "tests/test_example.py")

    def test_unittest_collection_and_runtime_must_both_match_exact_method_ids(self):
        entered = []

        class Local(unittest.TestCase):
            def test_one(self):
                entered.append("one")

            def test_two(self):
                entered.append("two")

            @unittest.skip("generated input")
            def test_optional(self):
                pass

        one, two, optional = [Local("test_"+name) for name in ("one", "two", "optional")]
        declared = [one.id(), two.id(), optional.id()]
        def run(suite):
            with patch.object(unittest.defaultTestLoader, "discover", return_value=suite), \
                    contextlib.redirect_stderr(io.StringIO()):
                q.unittest_file("test_generated.py", [optional.id()], declared)

        for malformed in ([one, optional], [one, one, optional], [one, two, optional, one]):
            with self.assertRaisesRegex(ValueError, "Collected unittest"):
                run(unittest.TestSuite(malformed))
        self.assertFalse(entered)
        run(unittest.TestSuite([unittest.TestSuite([one, two]), optional]))
        self.assertEqual(entered, ["one", "two"])

        class Changed(unittest.TestSuite):
            def run(self, result, debug=False):
                return unittest.TestSuite([one, one, optional]).run(result, debug)

        with self.assertRaisesRegex(ValueError, "Executed unittest"):
            run(Changed([one, two, optional]))


if __name__ == "__main__":
    unittest.main()
