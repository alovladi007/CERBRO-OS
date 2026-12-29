"""Generated-only checks of the independent toolchain audit and the retained public measurement."""
import base64
from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
import io
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import bids_toolchain as tools


class Toolchain(unittest.TestCase):
    def test_receipt_binds_earlier_record_and_runtime(self):
        tools.evidence()
        output = (ROOT/"docs/BIDS-TOOLCHAIN.json").read_bytes()
        self.assertEqual(sha256(output).hexdigest(), "d2208cafa1f735bbb0f51e8faadf6bb15cbbf2b72442a554587ac4ddd08e9b5b")
        result = json.loads(output)
        self.assertEqual(result["scope"], "static-after-validation")
        for field in ("processingCleared", "invokedValidation", "independentlyRebuilt"):
            self.assertIs(result[field], False)
        self.assertEqual(result["validationReceiptSha256"], tools.RECEIPT)
        self.assertEqual(result["nativeRuntime"]["executableSha256"], tools.DENO)
        self.assertEqual(result["localCodeMapSha256"], sha256(tools.canonical(tools.LAUNCHER)).hexdigest())
        self.assertEqual(result["distribution"]["mappedProjectFilesMatched"], 53)
        self.assertEqual(result["distribution"]["projectSourcesSha256"], tools.UPSTREAM)
        schema = result["embeddedSchema"]
        self.assertIs(schema["declaredVersionMatches"], False)
        self.assertEqual((schema["bidsVersion"], schema["dataDeclaredVersion"]), ("1.11.2","1.0.1"))
        self.assertEqual(schema["normalizedSha256"], tools.CANONICAL)

    def test_package_record_requires_each_member_once(self):
        data = b"generated"
        digest = base64.urlsafe_b64encode(sha256(data).digest()).rstrip(b"=")
        row = b"file.js,sha256="+digest+b",9\n"
        self_ref = tools.RECORD.encode()+b",,\n"
        tools.record_check({"file.js":data, tools.RECORD:row+self_ref})
        for changed in (row+row, self_ref, row+b"other,,\n", row.replace(b",9", b",8")+self_ref,
                        row+self_ref.replace(b",,", b",sha256=bad,")):
            with self.assertRaises(ValueError):
                tools.record_check({"file.js":data, tools.RECORD:changed})
        with self.assertRaises(ValueError):
            tools.record_check({"file.js":data[::-1], tools.RECORD:row+self_ref})

    def test_schema_decoding_only_accepts_literal_data(self):
        source = r'''{raw: 'a\x20b', plain: "safe: string", nested: [true, false, null, {v: 1}]}'''
        self.assertEqual(tools.decode_schema(source), {"raw":"a b", "plain":"safe: string",
                                                      "nested":[True, False, None, {"v":1}]})
        for invalid in ('{a: 1, a: 2}', '{thing: call()}', '{thing: `x${y}`}', '{a: 2 + 3}',
                        '{a: 3};doSomething()', '{a: function(){}}'):
            with self.assertRaises(ValueError):
                tools.decode_schema(invalid)

    def test_narrow_decimal_rule_cannot_replace_other_fields(self):
        schema = dict(meta={"expression_tests":[{}]*76+[{"result":[1]}]},
                      schema_version="2.0.1", bids_version="1.11.2", check=True)
        literal = tools.canonical(schema)
        bundle = (("// "+tools.SCHEMA_NAME+"\nvar schema_default = ").encode()+literal+
                  b";\n\n// deno:https://jsr.io/@bids/schema/2.0.1/mod.ts\nvar schema = schema_default;")
        schema["meta"]["expression_tests"][76]["result"] = [1.0]
        with patch.object(tools, "LITERAL", sha256(literal).hexdigest()), \
                patch.object(tools, "CANONICAL", sha256(literal).hexdigest()):
            tools.compare_schema(bundle, tools.canonical(schema))
            for altered in (dict(schema, check=1), dict(schema, bids_version="1.0.1")):
                with self.assertRaises(ValueError):
                    tools.compare_schema(bundle, tools.canonical(altered))
            with self.assertRaises(ValueError):
                tools.compare_schema(bundle, literal)
            with self.assertRaises(ValueError):
                tools.compare_schema(bundle+bundle, tools.canonical(schema))

    def test_runtime_and_tag_mismatches_stop_before_loading_inputs(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            file = root/"generated"
            file.write_bytes(b"fixture")
            self.assertEqual(tools.binary(file, 8), sha256(b"fixture").hexdigest())
            link = root/"alias"
            link.symlink_to(file)
            with self.assertRaises(ValueError):
                tools.binary(link, 8)
            with self.assertRaises(ValueError):
                tools.binary(file, 6)
            with patch.object(tools, "wheel_members", side_effect=AssertionError("wheel opened")):
                with self.assertRaises(ValueError):
                    tools.verify(root, file, file)
            with patch.object(tools, "git", return_value=b"0"*40):
                with self.assertRaises(ValueError):
                    tools.compare_release(root, {})

    def test_bad_arguments_and_wrong_reviewed_digest_never_echo_values(self):
        for args in [["/private-test"], ["/private-test"]*3+["--expect-report", "PRIVATE"]]:
            output = io.StringIO()
            with patch.object(tools, "verify", return_value={"private":"hidden"}), \
                    redirect_stderr(output), redirect_stdout(output):
                self.assertEqual(tools.main(args), 1)
            self.assertEqual(json.loads(output.getvalue()), {"status":"unverified"})


if __name__ == "__main__":
    unittest.main()
