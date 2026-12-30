"""Control the provenance gates without reading any participant inputs."""
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/"scripts"))
import eeg_transfer_recheck as check


class TransferRecheck(unittest.TestCase):
    def test_frozen_files_and_population(self):
        raw = check.approved()
        self.assertEqual(sha256(raw).hexdigest(), check.TRANSFER)
        report = json.loads(raw)
        self.assertEqual(report["sourceTest"]["trials"], 1918)
        self.assertEqual(report["external"]["trials"], 2346)
        self.assertEqual(report["refit"]["draws"], 10_000)
        with patch.object(check, "READER", "0"*64), self.assertRaises(ValueError):
            check.approved()

    def test_original_only_even_when_packed_counts_reconcile(self):
        groups = {k: dict(verified=n, expected=n, missing=0, packed=0, rejected=0)
                  for k, n in (("source", 327), ("graz", 18))}
        doc = dict(groups=groups, completeInputs=["source", "graz"], omitted=["cho"])
        check.check_cache(doc)
        for key in groups:
            for field in ("packed", "rejected", "missing", "verified"):
                with patch.dict(groups[key], {field: 1}), self.assertRaises(ValueError):
                    check.check_cache(doc)
        with self.assertRaises(ValueError):
            check.check_cache(doc | {"completeInputs": ["graz"]})

    def test_day_and_model_accounting_cannot_net_out(self):
        train, held = [None]*60, [None]*43
        days = {"T": list(range(9)), "E": list(range(9))}
        eeg = SimpleNamespace(physionet=lambda _: (train, held), graz=lambda _: (days, {}),
                              FEATURES=("a", "b", "c", "d", "e"))
        counts = [9590, 5815, 5915] + [786]*8 + [810]
        def compare(values):
            calls = iter(values)
            def decisions(a, b, keys):
                self.assertEqual(len(keys), 5 if a is train else 6)
                if a is not train:
                    self.assertEqual(a, b)
                return next(calls)
            return check.crosscheck(eeg, SimpleNamespace(check_decisions=decisions), None, None)
        self.assertEqual(sum(compare(counts).values()), 28418)
        counts[1] += 1
        counts[2] -= 1
        with self.assertRaises(ValueError):
            compare(counts)

    def test_publication_drift_and_input_changes_withhold_the_receipt(self):
        report = json.loads(check.approved())
        groups = {k: dict(verified=n, expected=n, missing=0, packed=0, rejected=0)
                  for k, n in (("source", 327), ("graz", 18))}
        before = dict(groups=groups, completeInputs=["source", "graz"], omitted=["cho"])
        audit, analyze = Mock(), Mock()
        modules = dict(eeg_cache_recovery=SimpleNamespace(audit=audit),
                       eeg_transfer=SimpleNamespace(analyze=analyze), verify_transfer=SimpleNamespace())
        with patch.dict(sys.modules, modules), patch.object(check, "version", check.VERSIONS.get), \
                patch.object(check, "crosscheck", return_value={}) as independent, \
                patch.object(sys, "version_info", (3, 12)), patch.object(sys, "platform", "linux"):
            audit.return_value = before
            analyze.return_value = report | {"schema": "changed"}
            with self.assertRaises(ValueError):
                check.replay(None, None)
            independent.assert_not_called()
            analyze.return_value = report
            audit.side_effect = [before, before | {"completeInputs": ["source"]}]
            with self.assertRaises(ValueError):
                check.replay(None, None)
            independent.assert_called_once()

    def test_cli_withholds_invalid_inputs_without_echoing_paths(self):
        proc = subprocess.run([sys.executable, "-I", "-B", check.__file__, "private-text", "private-graz"],
                              timeout=90, capture_output=True)
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(proc.stdout, b"")
        self.assertTrue(proc.stderr.startswith(b"Transfer replay withheld."))
        self.assertNotIn(b"private-", proc.stderr)


if __name__ == "__main__":
    unittest.main()
