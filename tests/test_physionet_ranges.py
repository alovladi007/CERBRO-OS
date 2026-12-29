"""Offline range transfer controls for both public PhysioNet release paths."""
from hashlib import sha256
from http.client import IncompleteRead
from io import BytesIO
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import physionet_ranges as ranges

EEG = ranges.BASE + "eegmmidb/1.0.0/S001/S001R04.edf"
SLEEP = ranges.BASE + "sleep-edfx/1.0.0/sleep-telemetry/ST7001J0-PSG.edf"
DIGEST = sha256(b"abcde").hexdigest()


class Response(BytesIO):
    def __init__(self, body, length, interval=None):
        super().__init__(body)
        self.headers = {"Content-Length": str(length), "Content-Range": interval}
        self.status = 206 if interval else 200


class Client:
    def __init__(self, *responses):
        self.responses = iter(responses)
        self.ranges = []

    def open(self, req, timeout):
        self.ranges.append(req.get_header("Range"))
        return next(self.responses)


class Transfers(unittest.TestCase):
    def test_resume_in_order(self):
        client = Client(Response(b"ab", 5), Response(b"c", 3, "bytes 2-4/5"),
                        Response(b"de", 2, "bytes 3-4/5"))
        self.assertEqual(ranges.read_verified(EEG, DIGEST, 5, client), b"abcde")
        self.assertEqual(client.ranges, [None, "bytes=2-", "bytes=3-"])

    def test_sleep_and_incomplete_read(self):
        class Truncated(Response):
            def read(self, _):
                raise IncompleteRead(b"ab")
        client = Client(Truncated(b"", 5), Response(b"cde", 3, "bytes 2-4/5"))
        self.assertEqual(ranges.read_verified(SLEEP, DIGEST, 60_000_000, client), b"abcde")
        self.assertEqual(client.ranges, [None, "bytes=2-"])

    def test_bad_integrity_or_range(self):
        for invalid in (Client(Response(b"xxxxx", 5)),
                        Client(Response(b"abc", 5), Response(b"de", 2, "bytes 1-2/5")),
                        Client(Response(b"abc", 5), Response(b"abcde", 5)),
                        Client(Response(b"", 10_000_000))):
            with self.assertRaises(ValueError):
                ranges.read_verified(EEG, DIGEST, 5, invalid)

    def test_unexpected_release(self):
        for url in ("https://example.invalid/", EEG + "?extra", SLEEP.replace("1.0.0", "2.0.0"),
                    SLEEP.replace("sleep-telemetry", ".."), EEG + "/../../extra"):
            with self.assertRaises(ValueError):
                ranges.read_verified(url, DIGEST, 5, Client())

    @patch.object(ranges, "sleep")
    def test_stalls_are_bounded(self, sleep):
        client = Client(*(Response(b"", 5) for _ in range(6)))
        with self.assertRaisesRegex(ValueError, "empty"):
            ranges.read_verified(SLEEP, DIGEST, 5, client)
        self.assertEqual(sleep.call_count, 5)
