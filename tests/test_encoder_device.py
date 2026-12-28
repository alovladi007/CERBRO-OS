import importlib.util
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))


@unittest.skipUnless(importlib.util.find_spec('torch'), 'Requires PyTorch')
class DeviceChecks(unittest.TestCase):
    def test_cpu_and_refuse_silent_fallback(self):
        import check_encoder_device as probe
        torch = probe.torch
        self.addCleanup(torch.set_num_threads, torch.get_num_threads())
        torch.set_num_threads(1)
        with patch.object(torch.cuda, 'is_available', return_value=False):
            with self.assertRaisesRegex(RuntimeError, 'CUDA is unavailable'):
                probe.probe('cuda')
            result = probe.probe('cpu')
        self.assertEqual(result['device'], {'type':'cpu'})
        self.assertEqual(result['scope'], 'generated-windows-only')
        self.assertEqual(result['windows'], 24)
        self.assertEqual(set(result['maxAbsoluteDifferences']), {'gradients','loss','logits'})

    def test_reference_mismatch_and_invalid_values(self):
        import check_encoder_device as probe
        cpu = probe.torch.zeros(1, dtype=probe.torch.float64)
        for x in (float('nan'), float('inf'), 1.0):
            with self.assertRaises(ValueError):
                probe.compare((cpu, cpu, cpu), (cpu, cpu, cpu+x))
