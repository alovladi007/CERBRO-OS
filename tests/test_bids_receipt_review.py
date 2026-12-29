"""Only reviewed public bytes and generated variations. No data, Deno, Git or network."""
from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/"scripts"))
import bids_receipt_review as verifier

PIN = "c39848e52fba15330fff732de8714569df3bcc50f07e8279d6b8620f81692c08"
REFERENCE = "8f6f9e77e9f4264e43d8df854c41b8f0460f4e7848ef15b12642ddfd1fba613e"
ORIGINAL = (ROOT/verifier.CAMRI).read_bytes()


class ReceiptTest(unittest.TestCase):
    def command(self, *args, ok=False, root=ROOT):
        stdout, stderr = StringIO(), StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            status = verifier.main(["--public-root", str(root), "--expect-manifest", PIN, *args])
        payload = stdout.getvalue()
        result = json.loads(payload)
        self.assertEqual(status, 0 if ok else 1)
        self.assertEqual(result["evidenceMatched"], ok)
        self.assertEqual(stderr.getvalue(), "")
        self.assertNotIn(str(root), payload)
        self.assertNotIn("PRIVATE_SENTINEL", payload)
        for key in ("processingCleared", "independentExecutionVerified", "validatorInvoked"):
            self.assertIs(result[key], False)
        if not ok:
            self.assertNotIn("camri", result)
            self.assertNotIn("brainvision", result)
        return result

    def test_verified_reference_and_hold_are_compatible(self):
        result = self.command(ok=True)
        self.assertEqual(result["publicFiles"], 23)
        self.assertEqual(result["manifestSha256"], PIN)
        self.assertEqual(result["detachedReport"], "not-supplied")
        brain = result["brainvision"]
        self.assertEqual(brain["decision"], "hold")
        self.assertIs(brain["payloadValidated"], False)
        self.assertEqual((brain["contrastsChecked"], brain["errors"], brain["warnings"]), (10, 541, 45492))
        self.assertTrue(brain["taskOrderPredictsEyeCondition"])
        self.assertEqual(brain["eyeContrastScreenedPeople"], 33)
        mouse = result["camri"]
        self.assertEqual(mouse["scope"], "nonhuman-release-validation-only")
        self.assertEqual((mouse["files"], mouse["images"], mouse["warningsPerPass"]), (66, 32, 644))
        self.assertTrue(mouse["negativeControlRejected"])
        self.assertFalse(mouse["publisherSha256"])
        self.assertEqual((mouse["declaredBids"], mouse["schemaBids"]), ("1.0.1", "1.11.2"))

    def test_reference_copy_is_explicit_and_does_not_claim_fresh_execution(self):
        result = self.command("--camri-report", str(ROOT/verifier.CAMRI), "--expect-report", REFERENCE, ok=True)
        self.assertEqual(result["detachedReport"], "identical-reference-bytes")
        compact = json.dumps(json.loads(ORIGINAL), separators=(",", ":")).encode()
        self.assertEqual(verifier.compare(ORIGINAL, compact), "same-report-reformatted")

    def test_changed_resource_values_only_and_no_raw_output(self):
        report = json.loads(ORIGINAL)
        for i, process in enumerate([report["negativeControl"], *report["validator"]["runs"]]):
            process.update(wallMillis=2134.5+i, peakKiB=32123+i)
        with TemporaryDirectory() as base:
            path = Path(base).resolve()/"PRIVATE_SENTINEL"
            raw = json.dumps(report).encode()
            path.write_bytes(raw)
            pin = sha256(raw).hexdigest()
            result = self.command("--camri-report", str(path), "--expect-report", pin, ok=True)
            self.assertEqual(result["detachedReport"], "matching-findings-resource-variation")
            for value in (pin, "2134.5", "32123"):
                self.assertNotIn(value, json.dumps(result))
            path.write_bytes(ORIGINAL)
            stopped = self.command("--camri-report", str(path), "--expect-report", pin)
            self.assertEqual(stopped["stoppedAt"], "report-pin")

    def test_invalid_resource_fields_held_in_each_process(self):
        for i in range(3):
            for key, values in (("peakKiB", [0, -1, 0.01, True, None, "13500"]),
                                ("wallMillis", [0.0, -1.0, 1, True, None, "1.00", float("nan"), float("inf")])):
                for value in values:
                    doc = json.loads(ORIGINAL)
                    [doc["negativeControl"], *doc["validator"]["runs"]][i][key] = value
                    with self.subTest(index=i, key=key, value=value), self.assertRaises(verifier.Hold):
                        verifier.compare(ORIGINAL, json.dumps(doc).encode())

    def test_detached_report_rejects_changed_findings_and_type_aliases(self):
        edits = [
            ("processingCleared", True), ("processingCleared", 0),
            ("coverage.files", 65), ("coverage.matchedLegacyKeys", 32.0),
            ("coverage.materializedSha256", "a"*64), ("coverage.inputFilesStable", 1),
            ("source.accession", "ds004148"), ("source.publisherSha256", True),
            ("source.commit", "0"*40), ("negativeControl.exitCode", 0),
            ("negativeControl.unreadableHeaderErrors", True), ("negativeControl.extra", "PRIVATE_SENTINEL"),
            ("validator.schemaBidsVersion", "1.0.1"), ("validator.scriptSha256", "a"*64),
            ("validator.matchesDeclaredBidsVersion", True), ("validator.errors", {"HIDDEN": 1}),
            ("validator.warnings", {"SIDECAR_KEY_RECOMMENDED": 644}), ("validator.runs", []),
            ("scope", "local-processing"), ("planSha256", "b"*64), ("independentStructure.gzipValid", 31)
        ]
        for key, value in edits:
            obj = json.loads(ORIGINAL)
            node, path = obj, key.split(".")
            for component in path[:-1]:
                node = node[component]
            node[path[-1]] = value
            with self.subTest(field=key), self.assertRaises(verifier.Hold):
                verifier.compare(ORIGINAL, json.dumps(obj).encode())

    def test_duplicate_keys_generated_control_and_malformed_detached_data(self):
        for raw in (ORIGINAL.replace(b'"files": 66', b'"files": 66,"files": 66'),
                    ORIGINAL.replace(b'2300.399', b'1e999'), b'{}', b'[]', b'\xff',
                    b'{"schema":"cerebro-camri-control-v1","validationPerformed":false}',
                    b'['*1400+b']'*1400):
            with self.assertRaises(verifier.Hold):
                verifier.compare(ORIGINAL, raw)

    def test_missing_pin_bad_paths_duplicate_input_and_no_private_echo(self):
        for args in (("--camri-report", "PRIVATE_SENTINEL"), ("--expect-report", REFERENCE),
                     ("--camri-report", "PRIVATE_SENTINEL", "--expect-report", REFERENCE),
                     ("--report-PRIVATE_SENTINEL", "public"), ("--expect-manifest", PIN)):
            self.command(*args)
        with self.assertRaisesRegex(verifier.Hold, "unsupported-manifest"):
            verifier.review(ROOT, "0"*64)
        with TemporaryDirectory() as base:
            path = Path(base).resolve()/"PRIVATE_SENTINEL"
            for raw in (b'{"PRIVATE_SENTINEL":true}', b" "*16385):
                path.write_bytes(raw)
                self.command("--camri-report", str(path), "--expect-report", sha256(raw).hexdigest())
            path.unlink()
            path.symlink_to(ROOT/verifier.CAMRI)
            self.command("--camri-report", str(path), "--expect-report", REFERENCE)

    def test_recovered_copy_mixed_release_and_no_code_execution(self):
        with TemporaryDirectory() as base:
            root = Path(base).resolve()
            for name in verifier.FILES:
                target = root/name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes((ROOT/name).read_bytes())
            self.command(ok=True, root=root)
            for name in ("scripts/camri_validation.py", verifier.PLAN, "web/lib/brainvision-validator.mjs",
                         verifier.PANEL, verifier.TOOLCHAIN, verifier.CAMRI):
                file = root/name
                original = file.read_bytes()
                file.write_bytes(original+b"\nPRIVATE_SENTINEL")
                result = self.command(root=root)
                self.assertEqual(result["stoppedAt"], "public-set-mismatch")
                file.write_bytes(original)
            (root/verifier.CAMRI).unlink()
            self.command(root=root)

    def test_end_check_detects_evidence_change_after_loading(self):
        with TemporaryDirectory() as base:
            path = Path(base).resolve()/"PRIVATE_SENTINEL"
            path.write_bytes(ORIGINAL)
            compare = verifier.compare

            def replace(a, b):
                path.write_bytes(b"replaced")
                return compare(a, b)

            with patch.object(verifier, "compare", replace):
                output = self.command("--camri-report", str(path), "--expect-report", REFERENCE)
                self.assertEqual(output["stoppedAt"], "file-drift")

    def test_scope_and_cross_report_checks_are_independent_of_manifest(self):
        data = verifier.public_files(ROOT, PIN, {})
        for name, old, new in (("order", b'"decision": "hold"', b'"decision": "clear"'),
                               ("validator", b'"payloadValidated": false', b'"payloadValidated": true'),
                               ("inventory", b'"candidatePeople": 33', b'"candidatePeople": 32'),
                               ("selection", b'"retained": 33', b'"retained": 30')):
            file = f"web/lib/brainvision-{name}.mjs"
            with self.assertRaises(verifier.Hold):
                verifier.brainvision({**data, file: data[file].replace(old, new, 1)})
        for name in (verifier.PANEL, "scripts/bids_release_gate.py", verifier.PLAN):
            with self.assertRaises(verifier.Hold):
                verifier.camri({**data, name: data[name]+b" "})


if __name__ == "__main__":
    unittest.main()
